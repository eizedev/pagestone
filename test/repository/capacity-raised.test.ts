// The image of the ceiling measurement (scripts/capacity-raised.ts): a scenario whose settings the
// server would refuse runs in it, and its replacement of the ceilings still finds its text, so a
// measurement past a ceiling never meets a server that does not start.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { imageFor, RAISED, RAISED_IMAGE } from "../../scripts/capacity-raised.ts";

test("a container with a setting past its ceiling runs in the raised image, others in the measured one", () => {
  assert.equal(imageFor([]), undefined);
  assert.equal(imageFor(["PAGESTONE_LIMITS_BUDGET_PRINTED_CELLS=60000"]), undefined);
  assert.equal(imageFor(["PAGESTONE_LIMITS_BUDGET_PRINTED_CELLS=60001"]), RAISED_IMAGE);
  assert.equal(imageFor([`PAGESTONE_LIMITS_REQUEST_BYTES=${String(1024 ** 3)}`]), RAISED_IMAGE);
});

test("the replacement of the ceilings finds its text exactly once in their source", () => {
  // the build keeps these lines of the source as they are: only types are removed
  const source = readFileSync("src/engine/settings/ceilings.ts", "utf8");
  const ceilings = RAISED.filter(([file]) => file === "engine/settings/ceilings.js");
  assert.equal(ceilings.length, 2);
  for (const [, from] of ceilings) assert.equal(source.split(from).length, 2, from);
});
