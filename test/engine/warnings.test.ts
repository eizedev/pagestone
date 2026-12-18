// The level a render fails from: the operator's, made stricter by a request or a command.
import assert from "node:assert/strict";
import { test } from "node:test";
import { failOnOf } from "../../src/engine/index.ts";

test("the operator's level is a floor: a request or a command can only make it stricter", () => {
  assert.equal(failOnOf("critical"), "critical");
  assert.equal(failOnOf("critical", undefined, "warning"), "warning");
  assert.equal(failOnOf("warning", "critical", "critical"), "warning");
});
