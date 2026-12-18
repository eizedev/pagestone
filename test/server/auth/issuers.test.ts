import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { base64url, SignJWT } from "jose";
import {
  addressProblem,
  metadataAddress,
  readIssuerKeys,
} from "../../../src/server/auth/discovery.ts";
import {
  isJwt,
  scopesOf,
  startIssuers,
  type IssuerEntry,
  type Issuers,
} from "../../../src/server/auth/issuers.ts";
import { issuerKey, startIssuer, type LocalIssuer } from "./issuer.ts";

const MAP = { "report-writers": ["render"], "template-authors": ["render", "own-templates"] };

const entryOf = (local: LocalIssuer): IssuerEntry => ({
  issuer: local.issuer,
  audience: "pagestone",
  scopes: { claim: "groups", map: MAP },
});

/** A log that keeps its lines. */
function testLog() {
  const lines: { level: string; event: string; fields: Record<string, unknown> }[] = [];
  return {
    lines,
    write(level: string, event: string, _msg: string, fields: Record<string, unknown> = {}) {
      lines.push({ level, event, fields });
    },
  };
}

/** Waits until the issuers that are not loaded are `expected`. */
async function settled(issuers: Issuers, expected: string[] = []): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    if (JSON.stringify(issuers.notLoaded()) === JSON.stringify(expected)) return;
    await sleep(10);
  }
  assert.deepEqual(issuers.notLoaded(), expected);
}

/** A clock the test moves forward. */
function clock() {
  const state = { offset: 0, now: () => Date.now() + state.offset };
  return state;
}

/** An unsigned token, as `alg: none` writes it. */
const unsigned = (claims: object) =>
  `${base64url.encode(JSON.stringify({ alg: "none" }))}.${base64url.encode(JSON.stringify(claims))}.`;

describe("sign-in with an issuer's tokens", () => {
  let local: LocalIssuer;
  let issuers: Issuers;
  const time = clock();
  const log = testLog();

  before(async () => {
    local = await startIssuer();
    issuers = startIssuers([entryOf(local)], { insecureLoopback: true, log, now: time.now });
    await settled(issuers);
  });
  after(async () => {
    issuers.close();
    await local.close();
  });

  it("signs in with issuer, subject and the scopes its groups map to", async () => {
    const token = await local.sign({ groups: ["template-authors", "staff"] });
    assert.deepEqual(await issuers.verify(token), {
      kind: "signed-in",
      issuer: local.issuer,
      subject: "user-1",
      scopes: ["own-templates", "render"],
    });
    assert.ok(log.lines.some((line) => line.event === "issuer_loaded"));
  });

  it("signs in with a token whose groups map to no scope, with no scopes", async () => {
    const verdict = await issuers.verify(await local.sign({ groups: ["staff"] }));
    assert.equal(verdict.kind, "signed-in");
    assert.deepEqual(verdict.scopes, []);
  });

  it("accepts every algorithm of the list", async () => {
    for (const alg of ["RS256", "PS256", "EdDSA"]) {
      const key = await issuerKey(alg);
      local.keys.push(key);
      time.offset += 61_000;
      const verdict = await issuers.verify(await local.sign({ groups: ["report-writers"] }, key));
      assert.equal(verdict.kind, "signed-in", alg);
    }
  });

  it("allows 60 seconds of clock difference, and not more", async () => {
    const seconds = Math.floor(time.now() / 1000);
    const late = await local.sign({ exp: seconds - 50 });
    assert.equal((await issuers.verify(late)).kind, "signed-in");
    const expired = await local.sign({ exp: seconds - 70 });
    assert.equal((await issuers.verify(expired)).kind, "refused");
    const early = await local.sign({ nbf: seconds + 50 });
    assert.equal((await issuers.verify(early)).kind, "signed-in");
    const notYet = await local.sign({ nbf: seconds + 70 });
    assert.equal((await issuers.verify(notYet)).kind, "refused");
  });

  it("refuses a token that fails a check", async () => {
    const [own] = local.keys;
    assert.ok(own);
    const forged = await issuerKey();
    const cases: Record<string, Promise<string> | string> = {
      "a wrong signature": local.sign({}, { ...forged, kid: own.kid }),
      "alg none": unsigned({ iss: local.issuer, aud: "pagestone", sub: "user-1", exp: 4e9 }),
      "an issuer not configured": local.sign({ iss: "https://elsewhere.example/" }),
      "the wrong audience": local.sign({ aud: "another" }),
      "no subject": local.sign({ sub: undefined }),
      "an empty subject": local.sign({ sub: "" }),
      "no expiry": local.sign({ exp: undefined }),
      "not a JWT": "a.b.c",
    };
    for (const [name, token] of Object.entries(cases)) {
      assert.deepEqual(await issuers.verify(await token), { kind: "refused" }, name);
    }
  });

  it("refuses an HMAC token signed with the issuer's public key as its secret", async () => {
    const [own] = local.keys;
    assert.ok(own);
    const secret = new TextEncoder().encode(JSON.stringify(own.jwk));
    const token = await new SignJWT({ aud: "pagestone", sub: "user-1", exp: 4e9 })
      .setIssuer(local.issuer)
      .setProtectedHeader({ alg: "HS256", kid: own.kid })
      .sign(secret);
    assert.deepEqual(await issuers.verify(token), { kind: "refused" });
  });
});

describe("the keys of an issuer", () => {
  it("reads them again for an unknown kid, at most once a minute", async () => {
    const local = await startIssuer();
    const time = clock();
    const issuers = startIssuers([entryOf(local)], {
      insecureLoopback: true,
      log: testLog(),
      now: time.now,
    });
    try {
      await settled(issuers);
      const reads = () => local.requests.filter((path) => path.endsWith("/jwks/")).length;
      assert.equal(reads(), 1);
      const rotated = await issuerKey();
      local.keys = [rotated];
      // within the minute after the start's read: no read, the token is refused
      const token = await local.sign({}, rotated);
      assert.equal((await issuers.verify(token)).kind, "refused");
      assert.equal(reads(), 1);
      time.offset += 61_000;
      assert.equal((await issuers.verify(token)).kind, "signed-in");
      assert.equal(reads(), 2);
      // made-up kids within the next minute cause no read
      for (const kid of ["made-up-1", "made-up-2", "made-up-3"]) {
        const fake = await local.sign({}, { ...rotated, kid });
        assert.equal((await issuers.verify(fake)).kind, "refused");
      }
      assert.equal(reads(), 2);
    } finally {
      issuers.close();
      await local.close();
    }
  });

  it("checks a token only with the keys of the issuer it names", async () => {
    const [one, two] = [await startIssuer("one"), await startIssuer("two")];
    const issuers = startIssuers([entryOf(one), entryOf(two)], {
      insecureLoopback: true,
      log: testLog(),
    });
    try {
      await settled(issuers);
      assert.equal((await issuers.verify(await two.sign())).kind, "signed-in");
      // signed with the first issuer's key, naming the second
      const crossed = await one.sign({ iss: two.issuer });
      assert.deepEqual(await issuers.verify(crossed), { kind: "refused" });
    } finally {
      issuers.close();
      await Promise.all([one.close(), two.close()]);
    }
  });

  it("answers not-loaded for an issuer it could not read, while the others sign in", async () => {
    const [up, down] = [await startIssuer("up"), await startIssuer("down")];
    down.metadata = { issuer: "https://another.example/", jwks_uri: `${down.issuer}jwks/` };
    const log = testLog();
    const issuers = startIssuers([entryOf(down), entryOf(up)], { insecureLoopback: true, log });
    try {
      await settled(issuers, [down.issuer]);
      assert.deepEqual(await issuers.verify(await down.sign()), {
        kind: "not-loaded",
        issuer: down.issuer,
        retryAfterSec: 30,
      });
      assert.equal((await issuers.verify(await up.sign())).kind, "signed-in");
      const warning = log.lines.find((line) => line.event === "issuer_unavailable");
      assert.equal(warning?.level, "warn");
      assert.equal(warning.fields["issuer"], down.issuer);
      assert.match(String(warning.fields["error"]), /names another issuer/);
    } finally {
      issuers.close();
      await Promise.all([up.close(), down.close()]);
    }
  });
});

describe("reading an issuer", () => {
  it("requests only https, or plain http to loopback when allowed for tests", () => {
    assert.equal(addressProblem("https://auth.example.org/", false), undefined);
    assert.equal(addressProblem("http://127.0.0.1:9000/", true), undefined);
    assert.equal(addressProblem("http://[::1]:9000/", true), undefined);
    assert.match(addressProblem("http://127.0.0.1:9000/", false) ?? "", /https/);
    assert.match(addressProblem("http://auth.example.org/", true) ?? "", /loopback/);
    assert.match(addressProblem("https://user:pass@auth.example.org/", false) ?? "", /password/);
    assert.match(addressProblem("auth.example.org", false) ?? "", /absolute/);
  });

  it("finds the metadata under the issuer as written", () => {
    const issuer = "https://auth.example.org/application/o/pagestone/";
    assert.equal(
      metadataAddress(issuer),
      "https://auth.example.org/application/o/pagestone/.well-known/openid-configuration",
    );
    assert.equal(
      metadataAddress("https://auth.example.org"),
      "https://auth.example.org/.well-known/openid-configuration",
    );
  });

  it("keeps only signing keys, and refuses a set of more than 20", async () => {
    const local = await startIssuer();
    try {
      const key = await issuerKey();
      local.keys = [key, { ...key, jwk: { ...key.jwk, kid: "enc", use: "enc" } }];
      assert.deepEqual((await readIssuerKeys(local.issuer, true)).keys, [key.jwk]);
      local.keys = Array.from({ length: 21 }, (_, i) => ({
        ...key,
        jwk: { ...key.jwk, kid: String(i) },
      }));
      await assert.rejects(readIssuerKeys(local.issuer, true), /more than 20 signing keys/);
    } finally {
      await local.close();
    }
  });

  it("follows no redirect and refuses an answer over its size", async () => {
    let answer: "redirect" | "large" = "redirect";
    const server = createServer((_request, response) => {
      if (answer === "redirect") {
        response.writeHead(302, { location: "http://127.0.0.1:1/" }).end();
      } else {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ padding: "x".repeat(300_000) }));
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const issuer = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/`;
    try {
      await assert.rejects(readIssuerKeys(issuer, true), /could not be reached/);
      answer = "large";
      await assert.rejects(readIssuerKeys(issuer, true), /more than 262144 bytes/);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});

describe("the scopes of a claim", () => {
  it("maps an array's strings or a text's words, and nothing the map does not own", () => {
    assert.deepEqual(scopesOf(["report-writers", 7, "x"], MAP), ["render"]);
    assert.deepEqual(scopesOf("report-writers template-authors", MAP), ["own-templates", "render"]);
    assert.deepEqual(scopesOf(["__proto__", "constructor", "toString"], MAP), []);
    assert.deepEqual(scopesOf(undefined, MAP), []);
  });

  it("reads a token with three parts as a JWT", () => {
    assert.equal(isJwt("a.b.c"), true);
    assert.equal(isJwt("IqW8JLoE3uq08wD8YZfzckJGx-CQKCdncHIYfG06kHo"), false);
  });
});
