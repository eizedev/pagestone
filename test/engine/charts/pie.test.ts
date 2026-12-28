// A pie's labels: each slice's value, its share of the whole with `share`, no label for a slice of
// 0, its names again in the legend below, and the warnings of a pie that may mislead: slices of
// 0, percentages that do not add up, or more slices than it labels.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { PIE_SLICES_LABELLED } from "../../../src/engine/charts/echarts/pie.ts";
import { CODES } from "../../../src/engine/index.ts";
import type { ChartRenderOptions } from "../../../src/engine/charts/echarts/renderer.ts";
import type { RenderWarning } from "../../../src/engine/warnings.ts";
import { render } from "./fixtures.ts";
import { texts } from "./svg-tree.ts";

const pie = (values: readonly number[], share?: boolean) => ({
  type: "pie",
  slices: values.map((value, i) => ({ label: `s${String(i)}`, value })),
  ...(share === undefined ? {} : { share }),
});

/** The warnings of `chart`, as `code path`, once it rendered. */
const warned = async (chart: object, replace: Partial<ChartRenderOptions> = {}) => {
  const warnings: RenderWarning[] = [];
  await render(chart, { ...replace, warn: (warning) => warnings.push(warning) });
  return warnings.map(({ code, path }) => `${code} ${path ?? ""}`);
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

  test("give slices of the same name a legend entry each, with their own figures", async () => {
    const same = {
      type: "pie",
      slices: [1, 3, 2].map((value, i) => ({ label: i === 1 ? "b" : "a", value })),
    };
    // the labels outside, then one legend entry per slice
    assert.deepEqual(texts(await render(same)), ["a", "1", "b", "3", "a", "2", "a", "b", "a"]);
    // a narrow pie carries its figures on the slices and in the legend
    const narrow = texts(await render({ ...same, share: true }, { width: 120, height: 200 }));
    assert.equal(narrow.filter((text) => text.startsWith("a")).length, 2, narrow.join(" | "));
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

  test("leave out a slice of 0, which has no area to point at, and warn", async () => {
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
    assert.deepEqual(await warned(pie([2, 0, 2])), ["pie-slice-unlabelled /slices"]);
    assert.deepEqual(await warned(pie([2, 2])), []);
  });
});

suite("a pie that may mislead", () => {
  test("of slices that are all 0 draws no slice and warns", async () => {
    // with a share too, though they share no whole (#760)
    for (const more of [{}, { share: true }, { share: true, donut: true }]) {
      const empty = { ...pie([0, 0]), ...more };
      assert.deepEqual(await warned(empty), ["pie-all-zero /slices"]);
      const svg = await render(empty);
      assert.deepEqual(texts(svg), []);
      assert.doesNotMatch(svg, /<path/);
    }
  });

  test("in percent warns unless its slices add up to 100, and prints as asked", async () => {
    const percent = { valueFormat: { style: "percent" as const } };
    assert.deepEqual(await warned(pie([4.2, 10]), percent), ["pie-percent-sum /number"]);
    assert.deepEqual(await warned(pie([60, 41.5]), percent), ["pie-percent-sum /number"]);
    assert.ok(texts(await render(pie([4.2, 10]), percent)).includes(`4,2${NBSP}%`));
    // shares rounded to one digit may add up to a little more or less than 100
    assert.deepEqual(await warned(pie([33.3, 33.3, 33.3]), percent), []);
    assert.ok(texts(await render(pie([33.3, 33.3, 33.3]), percent)).includes(`33,3${NBSP}%`));
    assert.deepEqual(await warned(pie([4.2, 10])), []);
  });

  test("of more slices than it can label beside them warns, and points to bars", async () => {
    const slices = (n: number) => pie(Array.from({ length: n }, () => 1));
    assert.deepEqual(await warned(slices(PIE_SLICES_LABELLED + 1)), ["pie-many-slices /data"]);
    assert.deepEqual(await warned(slices(PIE_SLICES_LABELLED)), []);
    // the catalogue names the same number
    assert.ok(CODES["pie-many-slices"].meaning.includes(String(PIE_SLICES_LABELLED)));
  });
});
