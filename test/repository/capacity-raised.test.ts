// The images of the ceiling measurement (scripts/capacity-raised.ts): a scenario whose settings
// the server would refuse runs with the ceilings lifted, and the replacement that lifts them still
// finds its text, so a measurement past a ceiling never meets a server that does not start.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { imageFor, LIFTED, UNBOUNDED_IMAGE } from "../../scripts/capacity-raised.ts";

test("a container with a setting past its ceiling runs with the ceilings lifted, others in the measured image", () => {
  assert.equal(imageFor([]), undefined);
  assert.equal(imageFor(["PAGESTONE_LIMITS_BUDGET_PRINTED_CELLS=60000"]), undefined);
  assert.equal(imageFor(["PAGESTONE_LIMITS_BUDGET_PRINTED_CELLS=60001"]), UNBOUNDED_IMAGE);
  assert.equal(imageFor([`PAGESTONE_LIMITS_REQUEST_BYTES=${String(1024 ** 3)}`]), UNBOUNDED_IMAGE);
});

test("the replacement of the ceilings finds its text exactly once in their source", () => {
  // the build keeps these lines of the source as they are: only types are removed
  const source = readFileSync("src/engine/settings/ceilings.ts", "utf8");
  assert.equal(LIFTED.length, 2);
  for (const [file, from] of LIFTED) {
    assert.equal(file, "engine/settings/ceilings.js");
    assert.equal(source.split(from).length, 2, from);
  }
});
