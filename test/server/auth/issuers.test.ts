// The check of an issuer's access tokens (src/server/auth/issuers.ts) against a local issuer on
// loopback: what signs in with which scopes, and every check a token can fail.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { base64url, SignJWT } from "jose";
import { isJwt, type Issuers } from "../../../src/server/auth/issuers.ts";
import { clock, entryOf, settled, started, testLog } from "./helpers.ts";
import { issuerKey, startIssuer, type LocalIssuer } from "./issuer.ts";

/** An unsigned token, as `alg: none` writes it. */
const unsigned = (claims: object) =>
  `${base64url.encode(JSON.stringify({ alg: "none" }))}.${base64url.encode(JSON.stringify(claims))}.`;

let local: LocalIssuer;
let issuers: Issuers;
const time = clock();
const log = testLog();

before(async () => {
  local = await startIssuer();
  issuers = started([entryOf(local)], { insecureLoopback: true, log, now: time.now });
  await settled(issuers);
});
after(async () => {
  issuers.close();
  await local.close();
});

describe("sign-in with an issuer's tokens", () => {
  it("signs in with issuer, subject and the scopes its groups map to", async () => {
    const token = await local.sign({ groups: ["report-writers", "staff"] });
    assert.deepEqual(await issuers.verify(token), {
      kind: "signed-in",
      issuer: local.issuer,
      subject: "user-1",
      scopes: ["render"],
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
});

describe("the checks of an issuer's token", () => {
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

describe("the scopes of a claim", () => {
  /** The scopes a token with `groups` signs in with. */
  async function scopesWith(groups: unknown): Promise<readonly string[]> {
    const verdict = await issuers.verify(await local.sign({ groups }));
    assert.equal(verdict.kind, "signed-in");
    return verdict.scopes;
  }

  it("maps an array's strings or a text's words, and nothing the map does not own", async () => {
    assert.deepEqual(await scopesWith(["report-writers", 7, "x"]), ["render"]);
    assert.deepEqual(await scopesWith("staff report-writers"), ["render"]);
    assert.deepEqual(await scopesWith("staff"), []);
    assert.deepEqual(await scopesWith(["__proto__", "constructor", "toString"]), []);
    assert.deepEqual(await scopesWith(undefined), []);
  });

  it("reads a token with three parts as a JWT", () => {
    assert.equal(isJwt("a.b.c"), true);
    assert.equal(isJwt("IqW8JLoE3uq08wD8YZfzckJGx-CQKCdncHIYfG06kHo"), false);
  });
});
