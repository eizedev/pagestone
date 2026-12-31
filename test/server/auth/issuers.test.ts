// The check of an issuer's access tokens (src/server/auth/issuers.ts) against a local issuer on
// loopback: what signs in with which scopes, and every check a token can fail.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { base64url, SignJWT } from "jose";
import { isJwt, type Issuers } from "../../../src/server/auth/issuers.ts";
import { clock, entryOf, settled, started, testLog } from "./helpers.ts";
import { issuerKey, startIssuer, type IssuerKey, type LocalIssuer } from "./issuer.ts";

/** An unsigned token, as `alg: none` writes it. */
const unsigned = (claims: object) =>
  `${base64url.encode(JSON.stringify({ alg: "none" }))}.${base64url.encode(JSON.stringify(claims))}.`;

let local: LocalIssuer;
let issuers: Issuers;

/** The verdict on a token `local`'s settings refuse: the reason, and the issuer as configured. */
const refusedBy = (reason: string) => ({ kind: "refused", reason, issuer: local.issuer });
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
      username: undefined,
      scopes: new Set(["render"]),
    });
    assert.ok(log.lines.some((line) => line.event === "issuer_loaded"));
  });

  it("reads the user name to show, printable and bounded, and no other type", async () => {
    const nameIn = async (preferred_username: unknown) => {
      const verdict = await issuers.verify(await local.sign({ preferred_username }));
      assert.equal(verdict.kind, "signed-in");
      return verdict.username;
    };
    assert.equal(await nameIn("alice"), "alice");
    assert.equal(await nameIn(" al\u202eice\n"), "alice");
    assert.equal((await nameIn("a".repeat(500)))?.length, 83);
    assert.equal(await nameIn("\u0000"), undefined);
    assert.equal(await nameIn({ name: "alice" }), undefined);
  });

  it("signs in with a token whose groups map to no scope, with no scopes", async () => {
    const verdict = await issuers.verify(await local.sign({ groups: ["staff"] }));
    assert.equal(verdict.kind, "signed-in");
    assert.deepEqual(verdict.scopes, new Set());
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
    assert.deepEqual(await issuers.verify(expired), refusedBy("expired"));
    const early = await local.sign({ nbf: seconds + 50 });
    assert.equal((await issuers.verify(early)).kind, "signed-in");
    const notYet = await local.sign({ nbf: seconds + 70 });
    assert.deepEqual(await issuers.verify(notYet), refusedBy("not_yet_valid"));
  });
});

describe("the checks of an issuer's token", () => {
  it("refuses a token that fails a check", async () => {
    const [own] = local.keys;
    assert.ok(own);
    const [, payload] = (await local.sign()).split(".");
    const forged = await issuerKey();
    // each with the reason the log line names; the two that name no configured issuer have none
    const nameless = ["an issuer not configured", "not a JWT"];
    const cases: Record<string, [Promise<string> | string, string]> = {
      "a wrong signature": [local.sign({}, { ...forged, kid: own.kid }), "signature"],
      "alg none": [
        unsigned({ iss: local.issuer, aud: "pagestone", sub: "user-1", exp: 4e9 }),
        "algorithm",
      ],
      "an issuer not configured": [
        local.sign({ iss: "https://elsewhere.example/" }),
        "unknown_issuer",
      ],
      "the wrong audience": [local.sign({ aud: "another" }), "audience"],
      "no subject": [local.sign({ sub: undefined }), "claims"],
      "an empty subject": [local.sign({ sub: "" }), "claims"],
      "no expiry": [local.sign({ exp: undefined }), "claims"],
      "a key the issuer does not have": [
        local.sign({}, { ...forged, kid: "other" }),
        "unknown_key",
      ],
      "not a JWT": ["a.b.c", "malformed"],
      "a header that does not parse": [`a.${String(payload)}.c`, "malformed"],
    };
    for (const [name, [token, reason]] of Object.entries(cases)) {
      const expected = nameless.includes(name) ? { kind: "refused", reason } : refusedBy(reason);
      assert.deepEqual(await issuers.verify(await token), expected, name);
    }
  });

  it("takes an aud list that holds the audience, and refuses one that does not", async () => {
    const holds = await local.sign({ aud: ["another", "pagestone"] });
    assert.equal((await issuers.verify(holds)).kind, "signed-in");
    const lacks = await local.sign({ aud: ["another", "third"] });
    assert.deepEqual(await issuers.verify(lacks), refusedBy("audience"));
  });

  it("refuses an HMAC token signed with the issuer's public key as its secret", async () => {
    const [own] = local.keys;
    assert.ok(own);
    const secret = new TextEncoder().encode(JSON.stringify(own.jwk));
    const token = await new SignJWT({ aud: "pagestone", sub: "user-1", exp: 4e9 })
      .setIssuer(local.issuer)
      .setProtectedHeader({ alg: "HS256", kid: own.kid })
      .sign(secret);
    assert.deepEqual(await issuers.verify(token), refusedBy("algorithm"));
  });
});

describe("the scopes of a claim", () => {
  /** The scopes a token with `groups` signs in with. */
  async function scopesWith(groups: unknown): Promise<readonly string[]> {
    const verdict = await issuers.verify(await local.sign({ groups }));
    assert.equal(verdict.kind, "signed-in");
    return [...verdict.scopes].sort();
  }

  it("maps an array's strings or a text's words, and nothing the map does not own", async () => {
    assert.deepEqual(await scopesWith(["report-writers", 7, "x"]), ["render"]);
    assert.deepEqual(await scopesWith("staff report-writers"), ["render"]);
    assert.deepEqual(await scopesWith("staff"), []);
    assert.deepEqual(await scopesWith(["__proto__", "constructor", "toString"]), []);
    assert.deepEqual(await scopesWith(undefined), []);
  });

  it("gives the scopes of a set, and those of several values together", async () => {
    const user = ["render", "reports:change", "reports:create", "reports:delete"];
    assert.deepEqual(await scopesWith(["report-users"]), user);
    assert.deepEqual(await scopesWith(["report-writers", "report-admins"]), [
      ...user,
      "reports:manage",
    ]);
  });

  it("reads a token with three parts as a JWT", () => {
    assert.equal(isJwt("a.b.c"), true);
    assert.equal(isJwt("IqW8JLoE3uq08wD8YZfzckJGx-CQKCdncHIYfG06kHo"), false);
  });
});

describe("the algorithm of a token and its key", () => {
  /** A token signed with `key`, valid on the test clock, which the tests above moved ahead. */
  const signed = (key: IssuerKey) => local.sign({ exp: Math.floor(time.now() / 1000) + 300 }, key);

  /**
   * Serves `keys` and makes the issuer read them, so a refusal below is the check's and not a key
   * the server has not read: a probe key's token signs in only after the read.
   */
  async function served(...keys: IssuerKey[]): Promise<void> {
    const probe = await issuerKey();
    local.keys.push(...keys, probe);
    time.offset += 61_000;
    assert.equal((await issuers.verify(await signed(probe))).kind, "signed-in");
  }

  /** `key` as the key set serves it without an `alg`. */
  const withoutAlg = (key: IssuerKey): IssuerKey => {
    const jwk = { ...key.jwk };
    delete jwk.alg;
    return { ...key, jwk };
  };

  it("refuses a token signed with an algorithm outside the list, whether or not its key names one", async () => {
    const rs512 = await issuerKey("RS512");
    const es384 = await issuerKey("ES384");
    const bare = withoutAlg(await issuerKey("RS512"));
    await served(rs512, es384, bare);
    for (const key of [rs512, es384, bare]) {
      assert.deepEqual(await issuers.verify(await signed(key)), refusedBy("algorithm"), key.kid);
    }
  });

  it("refuses a token whose alg differs from its key's alg", async () => {
    // signed with PS256, while the key set names the key RS256
    const pss = await issuerKey("PS256");
    const labelled: IssuerKey = { ...pss, jwk: { ...pss.jwk, alg: "RS256" } };
    await served(labelled);
    // no key of the set fits the token's alg
    assert.deepEqual(await issuers.verify(await signed(labelled)), refusedBy("unknown_key"));
  });

  it("signs in with a key that names no alg", async () => {
    const bare = withoutAlg(await issuerKey("ES256"));
    await served(bare);
    assert.equal((await issuers.verify(await signed(bare))).kind, "signed-in");
  });
});
