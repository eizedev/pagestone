// A plain line's value axis spans its values only where its labels can be read; elsewhere it starts
// at zero (#263). The values are the measurements of the issue, in German numbers (fixtures.ts).
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import type { ChartRenderOptions } from "../../../src/engine/charts/echarts/renderer.ts";
import { render } from "./fixtures.ts";

/** The value axis's labels of a line chart of `values`, in order. */
async function axis(
  values: (number | null)[],
  valueFormat?: ChartRenderOptions["valueFormat"],
): Promise<string[]> {
  const categories = values.map((_, i) => `c${String(i)}`);
  const svg = await render(
    { type: "line", categories, series: [{ name: "s", values }] },
    valueFormat === undefined ? {} : { valueFormat },
  );
  return [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)]
    .map(([, text]) => text ?? "")
    .filter((text) => !/^c\d+$/.test(text));
}

suite("a line's value axis", () => {
  test("spans values whose steps its format shows", async () => {
    const labels = await axis([99.7, 100]);
    assert.equal(labels[0], "99,7");
    assert.equal(new Set(labels).size, labels.length, labels.join(", "));
    // more decimals show smaller steps
    const fine = await axis([1, 1.001], { digits: 6 });
    assert.ok(!fine.includes("0,000000"), fine.join(", "));
    assert.equal(new Set(fine).size, fine.length, fine.join(", "));
  });

  test("spans close values at the steps ECharts takes, negative ones and gaps too", async () => {
    // a step of 0.01 shows in two decimals, though a fifth of the span, 0.008, would not
    const close = await axis([99.9, 99.94], { style: "percent", digits: 2 });
    assert.ok(close.includes("99,90&nbsp;%") && close.includes("99,94&nbsp;%"), close.join(", "));
    const crossing = await axis([-1, null, 1]);
    assert.ok(crossing.includes("-1") && !crossing.includes("-2"), crossing.join(", "));
  });

  test("starts at zero where its format would show the same label at every step", async () => {
    for (const values of [
      [0.3, 0.1 + 0.2],
      [0.9995, 0.9999],
      [1, 1.001],
      [1_000_000, 1_000_000.001],
      // steps too fine to count at that size: no endless count of them
      [1e13, 1e13 + 0.004],
      [999_999_999_999_999.5, 1e15],
      [-1e15, -999_999_999_999_999.5],
    ]) {
      const labels = await axis(values);
      assert.ok(labels.includes("0"), `${values.join(", ")}: ${labels.join(", ")}`);
      assert.equal(
        new Set(labels).size,
        labels.length,
        `${values.join(", ")}: ${labels.join(", ")}`,
      );
    }
  });

  test("starts at zero, with labels, where its values differ by less than ECharts can label", async () => {
    for (const values of [
      [1e-10, 1e-10 + 1e-20],
      [1e-14, 1e-14 + 1e-25],
    ]) {
      const labels = await axis(values);
      // labels from zero, each "0" in a format of three decimals: the axis is there to read
      assert.ok(
        labels.length > 1 && labels[0] === "0",
        `${values.join(", ")}: ${labels.join(", ")}`,
      );
    }
  });
});
