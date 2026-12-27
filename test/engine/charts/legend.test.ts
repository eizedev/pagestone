// The legend under a chart prints whole: letters that reach below their line, such as g, stay inside
// the chart, in every chart type with a legend, and it stays clear of the axis labels above.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { cssPixels } from "../../../src/engine/tokens/values.ts";
import { render } from "./fixtures.ts";
import { elements, place } from "./svg-tree.ts";

/** The size of every text here. */
const SIZE = 10;

/**
 * How far Inter's letters reach from the middle of their line, as a share of their size: half its
 * ascent of 0.969 and its descent of 0.241, as SVG's `central` baseline centres them.
 */
const REACH = (0.969 + 0.241) / 2;

/** Heights in points, that of a chart block first: ECharts rounds where a legend stands to a pixel. */
const HEIGHTS = [270, 271, 272, 320];

/** Asserts that every text of `chart` ends within it at each of HEIGHTS, and returns the first SVG. */
async function whole(chart: { type: string }, width = 480): Promise<string> {
  const svgs = await Promise.all(HEIGHTS.map((height) => render(chart, { width, height })));
  svgs.forEach((svg, i) => {
    const edge = cssPixels({ value: HEIGHTS[i] ?? 0, unit: "pt" });
    const foot = lowest(svg) + REACH * SIZE;
    assert.ok(foot <= edge, `${chart.type}: ${String(foot)} of ${String(edge)}`);
  });
  return svgs[0] ?? "";
}

const categories = ["Jan", "Feb"];

/** The chart types with a legend, each of the names `names`. */
const legends = (names: string[]) => {
  const series = names.map((name, i) => ({ name, values: [i + 1, 2] }));
  return [
    { type: "line", categories, series },
    { type: "bar", categories, series },
    { type: "bar", categories, series, stacked: true },
    { type: "bar", categories, series, horizontal: true, valueAxis: { title: "Jan" } },
    { type: "pie", slices: names.map((label, i) => ({ label, value: i + 1 })) },
    { type: "pie", donut: true, slices: names.map((label) => ({ label, value: 1 })) },
  ];
};

/** The middle of the lowest text of `svg`. */
function lowest(svg: string): number {
  const places = elements(svg).filter(({ tag }) => tag === "text");
  return Math.max(...places.map(({ text }) => place(svg, text).y));
}

/** The lines `names` print in, from the top. */
function linesOf(svg: string, names: string[]): number[] {
  const at = elements(svg).filter(({ tag, text }) => tag === "text" && names.includes(text));
  return [...new Set(at.map(({ text }) => place(svg, text).y))].sort((a, b) => a - b);
}

suite("the legend under a chart prints whole", () => {
  const few = ["Anfragen", "Störungen", "Änderungen"];
  const many = Array.from({ length: 11 }, (_, i) => `Störungen Gruppe ${String(i)}`);
  for (const [rows, names] of [
    ["one row", few],
    ["several rows", many],
  ] as const) {
    test(`with ${rows}, in every chart type`, async () => {
      for (const chart of legends(names)) {
        const svg = await whole(chart);
        if (chart.type === "pie") continue;
        const lines = linesOf(svg, names);
        assert.equal(lines.length > 1, names === many, chart.type);
        // the first line stays a line clear of the axis labels above it
        const above = place(svg, "Jan").y;
        assert.ok((lines[0] ?? 0) - above >= 2 * SIZE, `${chart.type}: ${String(lines[0])}`);
      }
    });
  }

  test("and so does the scale under a heatmap", async () => {
    for (const width of [480, 120]) {
      const values = [[1.5, 20_000.25]];
      const chart = { type: "heatmap", x: categories, y: ["g"], values };
      await whole(chart, width);
    }
  });
});
