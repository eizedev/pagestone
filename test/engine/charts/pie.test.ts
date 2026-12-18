// A pie's labels: each slice's value, its share of the whole with `share`, no label for a slice of
// 0, and the refusals of a pie that would mislead: all slices 0, or percentages that do not add up.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { ChartError } from "../../../src/engine/charts/limits.ts";
import { render } from "./fixtures.ts";
import { texts } from "./svg-tree.ts";

const pie = (values: readonly number[], share?: boolean) => ({
  type: "pie",
  slices: values.map((value, i) => ({ label: `s${String(i)}`, value })),
  ...(share === undefined ? {} : { share }),
});

const refused = async (chart: object, replace = {}) => {
  await assert.rejects(render(chart, replace), (error: Error) => {
    assert.ok(error instanceof ChartError);
    assert.equal(error.code, "chart-value");
    return true;
  });
};

suite("a pie's labels", () => {
  test("show the value, and with share its share of the whole", async () => {
    // the fixtures' numbers locale is de-DE
    assert.deepEqual(texts(await render(pie([1, 3]))), ["s0", "1", "s1", "3"]);
    assert.deepEqual(texts(await render(pie([1, 3], true))), [
      "s0",
      "1 (25,0\u00a0%)",
      "s1",
      "3 (75,0\u00a0%)",
    ]);
  });

  test("leave out a slice of 0, which has no area to point at", async () => {
    const shown = texts(await render(pie([2, 0, 2], true)));
    assert.deepEqual(shown, ["s0", "2 (50,0\u00a0%)", "s2", "2 (50,0\u00a0%)"]);
  });
});

suite("a pie that would mislead", () => {
  test("of slices that are all 0 is refused", async () => {
    await refused(pie([0, 0]));
  });

  test("in percent is refused unless its slices add up to 100", async () => {
    const percent = { valueFormat: { style: "percent" as const } };
    await refused(pie([4.2, 10]), percent);
    await refused(pie([60, 41.5]), percent);
    // shares rounded to one digit may add up to a little more or less than 100
    assert.ok(texts(await render(pie([33.3, 33.3, 33.3]), percent)).includes("33,3\u00a0%"));
    assert.ok(texts(await render(pie([4.2, 10]))).includes("4,2"));
  });
});
