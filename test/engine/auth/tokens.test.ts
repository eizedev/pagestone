// Static API tokens: how one is made and hashed, when it expires, and the check of the entries
// of auth.tokens that the server's start applies.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  checkTokens,
  hashBytes,
  isExpired,
  newToken,
  tokenHash,
  type TokenEntry,
} from "../../../src/engine/auth/tokens.ts";

const hashOf = (token: string) => tokenHash(token).toString("base64url");

/** A good entry, with `fields` over it. */
const entry = (fields: Record<string, unknown> = {}) => ({
  name: "reports",
  sha256: hashOf("a token"),
  scopes: ["render"],
  ...fields,
});

/** The problem of the entries, or a failed assertion when they pass. */
function problemOf(value: unknown): string {
  const result = checkTokens(value);
  assert.ok("problem" in result, "the entries pass");
  return result.problem;
}

test("a new token is 32 random bytes in base64url, and its hash is SHA-256", () => {
  const token = newToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(Buffer.from(token, "base64url").length, 32);
  assert.notEqual(newToken(), token);
  assert.deepEqual(tokenHash(token), createHash("sha256").update(token).digest());
  assert.deepEqual(hashBytes(hashOf(token)), tokenHash(token));
});

test("a hash must be base64url of 32 bytes", () => {
  // the same 32 bytes with the two unused bits of the last character set: another spelling
  const hash = hashOf("x");
  const last = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const respelled = hash.slice(0, -1) + (last[last.indexOf(hash.slice(-1)) + 1] ?? "");
  assert.deepEqual(Buffer.from(respelled, "base64url"), Buffer.from(hash, "base64url"));
  for (const wrong of ["", "abc", `${hash}A`, hash.replace(/^./, "+"), respelled]) {
    assert.equal(hashBytes(wrong), undefined, wrong);
  }
});

test("a token is valid through its last day in UTC, and one without an end never expires", () => {
  const token: TokenEntry = { name: "a", sha256: "", scopes: [], expires: "2027-06-30" };
  assert.equal(isExpired(token, new Date("2027-06-30T23:59:59.999Z")), false);
  assert.equal(isExpired(token, new Date("2027-07-01T00:00:00Z")), true);
  assert.equal(isExpired({ name: "a", sha256: "", scopes: [] }, new Date("2999-01-01")), false);
});

test("good entries pass, an empty list too", () => {
  const tokens = [entry(), entry({ name: "none", sha256: hashOf("b"), scopes: [] })];
  assert.deepEqual(checkTokens(tokens), { tokens });
  assert.deepEqual(checkTokens([entry({ expires: "2027-06-30" })]), {
    tokens: [entry({ expires: "2027-06-30" })],
  });
  const renewed = [entry(), entry({ name: "new", owner: "reports", sha256: hashOf("b") })];
  assert.deepEqual(checkTokens(renewed), { tokens: renewed }, "an owner may be another's name");
  assert.deepEqual(checkTokens([]), { tokens: [] });
});

test("refuses a duplicate name or hash, an unknown scope and a hash that is not 32 bytes", () => {
  const second = entry({ name: "other", sha256: hashOf("b") });
  assert.equal(
    problemOf([entry(), { ...second, name: "reports" }]),
    "Token 2 has a name another token has.",
  );
  assert.equal(
    problemOf([entry(), { ...second, sha256: entry().sha256 }]),
    "Token 2 has the hash of another token.",
  );
  assert.equal(
    problemOf([entry({ scopes: ["admin"] })]),
    "Token 1 has a scope that is not one of render, reports:create, reports:change, reports:delete, reports:manage, user, manager.",
  );
  assert.equal(
    problemOf([entry({ sha256: Buffer.alloc(16).toString("base64url") })]),
    "Token 1 has a sha256 that is no base64url of 32 bytes.",
  );
});

test("refuses every other entry that is not as described, naming it by its place only", () => {
  const cases: [unknown, string][] = [
    [{}, "is not a list of tokens."],
    [["token"], "Token 1 is not an object."],
    [
      [entry({ token: "a token" })],
      "Token 1 has a field that is not name, owner, sha256, scopes or expires.",
    ],
    [[entry({ name: "" })], "Token 1 has no name."],
    [[entry({ name: "reports " })], "Token 1 has a name that starts or ends with a space."],
    [
      [entry({ name: "a\nb" })],
      "Token 1 has a name that is not one printable line of at most 64 characters.",
    ],
    [
      [entry({ name: "a".repeat(65) })],
      "Token 1 has a name that is not one printable line of at most 64 characters.",
    ],
    [[entry({ owner: "" })], "Token 1 has no owner."],
    [
      [entry({ owner: "a\nb" })],
      "Token 1 has an owner that is not one printable line of at most 64 characters.",
    ],
    [[entry({ scopes: "render" })], "Token 1 has no list of scopes."],
    [[entry({ scopes: ["render", "render"] })], "Token 1 names a scope twice."],
    [
      [entry({ expires: "2027-02-30" })],
      "Token 1 has an expires that is no day written YYYY-MM-DD.",
    ],
    [
      [entry({ expires: "30.06.2027" })],
      "Token 1 has an expires that is no day written YYYY-MM-DD.",
    ],
  ];
  for (const [value, problem] of cases) assert.equal(problemOf(value), problem);
});
