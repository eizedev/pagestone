// Lengths in SVG and its CSS (svg/units.ts), and values so long that reading them more than once
// would keep the server busy.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { cpuTime } from "../cpu-time.ts";
import { lengthInPixels } from "../../../src/engine/svg/units.ts";
import { reason, svg } from "./cases.ts";

suite("a very long number", () => {
  const digits = "1".repeat(500_000);

  test("is read in one pass", () => {
    const { result, ms } = cpuTime(() => [
      lengthInPixels(`${digits}!`),
      lengthInPixels(`${digits}.${digits}!`),
      lengthInPixels(`${" ".repeat(500_000)}!`),
      lengthInPixels(`1${" ".repeat(500_000)}!`),
    ]);
    assert.deepEqual(result, [NaN, NaN, NaN, NaN]);
    assert.ok(ms < 1000, `${String(ms)} ms`);
  });

  test("does not hold the check up as a size or in a dash array", () => {
    const { ms } = cpuTime(() => {
      const sized = `<svg xmlns="http://www.w3.org/2000/svg" width="${digits}!" height="1"/>`;
      assert.equal(reason(sized, "caller"), "no usable viewBox");
      const dashed = `<path d="M0 0H9" stroke-dasharray="${digits}!"/>`;
      assert.notEqual(reason(svg(dashed)), "accepted");
    });
    assert.ok(ms < 2000, `${String(ms)} ms`);
  });

  test("is still a length with a point, an exponent or a unit", () => {
    const lengths = ["1", "1.", "1.5", ".5", "-1.5e3", "+2E-1px", " 1e0in ", "1.e2"];
    assert.deepEqual(lengths.map(lengthInPixels), [1, 1, 1.5, 0.5, -1500, 0.2, 96, 100]);
    assert.deepEqual(["", ".", "e5", "1.2.3", "5%"].map(lengthInPixels), Array(5).fill(NaN));
  });
});
