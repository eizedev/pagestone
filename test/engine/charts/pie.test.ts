// A pie's labels: each slice's value, its share of the whole with `share`, no label for a slice of
// 0, its names again in the legend below, and the refusals of a pie that would mislead: all slices 0, or percentages that do not add up.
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

const refused = async (chart: object, replace = {}, path = "") => {
  await assert.rejects(render(chart, replace), (error: Error) => {
    assert.ok(error instanceof ChartError);
    assert.equal(error.code, "chart-value");
    assert.equal(error.path, path);
    return true;
  });
};

const NBSP = "\u00a0";

suite("a pie's labels", () => {
  test("show the value, and with share its share of the whole on a line of its own", async () => {
    // the fixtures' numbers locale is de-DE
    // the labels outside, then the legend below
    assert.deepEqual(texts(await render(pie([1, 3]))), ["s0", "1", "s1", "3", "s0", "s1"]);
    const shown = texts(await render(pie([1, 3], true)));
    assert.deepEqual(shown, ["s0", "1", `25,0${NBSP}%`, "s1", "3", `75,0${NBSP}%`, "s0", "s1"]);
  });

  test("never show a slice with a value as 0.0 % or, beside others, as 100.0 %", async () => {
    const shown = texts(await render(pie([100_000, 1, 2], true)));
    assert.deepEqual(
      shown.filter((text) => text.endsWith("%")),
      [`>99,9${NBSP}%`, `<0,1${NBSP}%`, `<0,1${NBSP}%`],
    );
    assert.ok(texts(await render(pie([5], true))).includes(`100,0${NBSP}%`));
  });

  test("keep the share of a long value whole in a narrow chart", async () => {
    const shown = texts(await render(pie([1_234_567.89, 3_800_000.5], true), { width: 300 }));
    assert.ok(shown.includes(`24,5${NBSP}%`), shown.join(" | "));
  });

  test("keep every category of a crowded pie, with the share after the value", async () => {
    const values = Array.from({ length: 14 }, (_, i) => i + 1);
    const shown = texts(await render(pie(values, true), { width: 300, height: 200 }));
    // each name outside its slice and in the legend
    assert.equal(shown.filter((text) => /^s\d+$/.test(text)).length, 28, shown.join(" | "));
    assert.ok(shown.includes(`1 (1,0${NBSP}%)`), shown.join(" | "));
  });

  test("leave out a slice of 0, which has no area to point at", async () => {
    const shown = texts(await render(pie([2, 0, 2], true)));
    // the legend names it with its value, which no label shows
    assert.deepEqual(shown, [
      "s0",
      "2",
      `50,0${NBSP}%`,
      "s2",
      "2",
      `50,0${NBSP}%`,
      "s0",
      "s1 0",
      "s2",
    ]);
  });
});

suite("a pie that would mislead", () => {
  test("of slices that are all 0 is refused", async () => {
    await refused(pie([0, 0]), {}, "/slices");
  });

  test("in percent is refused unless its slices add up to 100", async () => {
    const percent = { valueFormat: { style: "percent" as const } };
    await refused(pie([4.2, 10]), percent, "/number");
    await refused(pie([60, 41.5]), percent, "/number");
    // shares rounded to one digit may add up to a little more or less than 100
    assert.ok(texts(await render(pie([33.3, 33.3, 33.3]), percent)).includes(`33,3${NBSP}%`));
    assert.ok(texts(await render(pie([4.2, 10]))).includes("4,2"));
  });
});
