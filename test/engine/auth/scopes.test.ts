// The scopes a token's entry or an issuer's map grants, each alone or several by the name of a set.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isGrant, scopesOf } from "../../../src/engine/auth/scopes.ts";

test("a set gives exactly these scopes, and grants add up", () => {
  // public interface: a set that grew would give callers rights nobody entered
  const user = ["render", "reports:create", "reports:change", "reports:delete"];
  assert.deepEqual([...scopesOf(["user"])], user);
  assert.deepEqual([...scopesOf(["manager"])], [...user, "reports:manage"]);
  assert.deepEqual([...scopesOf(["reports:create"])], ["reports:create"]);
  assert.deepEqual([...scopesOf(["render", "user", "render"])], user);
  assert.deepEqual([...scopesOf([])], []);
});

test("knows no other name", () => {
  for (const name of ["reports:manage", "user", "manager"]) assert.ok(isGrant(name), name);
  for (const name of ["admin", "create", "toString", "", 1, null]) {
    assert.ok(!isGrant(name), String(name));
  }
});
