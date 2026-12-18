// The keys of an issuer (src/server/auth/issuers.ts and discovery.ts) against local issuers on
// loopback: reading them again for an unknown kid, several issuers, one that cannot be read, and
// the limits of every request to an issuer.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { addressProblem, readIssuerKeys } from "../../../src/server/auth/discovery.ts";
import { clock, entryOf, settled, started, testLog } from "./helpers.ts";
import { issuerKey, startIssuer } from "./issuer.ts";

describe("the keys of an issuer", () => {
  it("reads them again for an unknown kid, at most once a minute", async () => {
    const local = await startIssuer();
    const time = clock();
    const issuers = started([entryOf(local)], {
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
});

describe("several issuers", () => {
  it("checks a token only with the keys of the issuer it names", async () => {
    const [one, two] = [await startIssuer("one"), await startIssuer("two")];
    const issuers = started([entryOf(one), entryOf(two)], {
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
    const issuers = started([entryOf(down), entryOf(up)], { insecureLoopback: true, log });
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
