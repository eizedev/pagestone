// One chart of each type, the formats the tests render with, and a render helper.
import {
  echartsRenderer,
  type ChartRenderOptions,
} from "../../../src/engine/charts/echarts/renderer.ts";
import type { ChartSpec } from "../../../src/engine/charts/spec.ts";

import { resolveLocale } from "../../../src/engine/locale/resolve.ts";

/** German numbers and English dates, so a test sees which aspect a text took. */
export const locale = resolveLocale({ numbers: "de-DE", dates: "en-GB" });

/** A chart of each type, with every label a caller can set. */
export function charts(label = (place: string) => place): ChartSpec[] {
  const categories = [label("first"), label("second")];
  const series = [
    { name: label("series a"), values: [1, 2] },
    { name: label("series b"), values: [3, null] },
  ];
  const axes = {
    valueAxis: { title: label("value axis") },
    categoryAxis: { title: label("category axis") },
  };
  return [
    {
      type: "line",
      title: label("line title"),
      categories,
      series,
      area: true,
      labels: true,
      ...axes,
    },
    { type: "bar", title: label("bar title"), categories, series, stacked: true, labels: true },
    { type: "bar", categories, series, horizontal: true, labels: true, ...axes },
    {
      type: "pie",
      title: label("pie title"),
      slices: [
        { label: label("slice a"), value: 2 },
        { label: label("slice b"), value: 1 },
      ],
    },
    { type: "gauge", title: label("gauge title"), value: 40, label: label("gauge label") },
    {
      type: "heatmap",
      title: label("heatmap title"),
      x: categories,
      y: [label("row a"), label("row b")],
      values: [
        [1, 2],
        [null, 4],
      ],
      labels: true,
    },
  ];
}

export const options: ChartRenderOptions = {
  width: 480,
  height: 320,
  id: "chart-1",
  locale,
};

/** The SVG of a chart, with the test options and any of them replaced. */
export function render(chart: unknown, replace: Partial<ChartRenderOptions> = {}): Promise<string> {
  return echartsRenderer.render(chart as ChartSpec, { ...options, ...replace });
}

/** Names Object.prototype has, which a chart must treat as any other text. */
export const OBJECT_NAMES = ["__proto__", "constructor", "toString", "hasOwnProperty"] as const;

/**
 * A render request whose data set has OBJECT_NAMES as its column names and its categories, drawn
 * as a bar, a line and a pie chart with those names as labels, for the command line and the server.
 */
export function objectNamesRequest(): unknown {
  const [category, ...values] = OBJECT_NAMES;
  const rows = OBJECT_NAMES.map((name, i) => [name, ...values.map((_, j) => String(i + j))]);
  const content = [OBJECT_NAMES, ...rows].map((row) => row.join(",")).join("\n");
  const series = values.map((column, i) => ({ column, label: OBJECT_NAMES[i] }));
  const chart = { type: "chart", data: "names", category, series };
  return {
    schemaVersion: 1,
    report: {
      schemaVersion: 1,
      title: "Names",
      sections: [
        {
          blocks: [
            { ...chart, chart: "bar", title: category },
            { ...chart, chart: "line", labels: true },
            { type: "chart", chart: "pie", data: "names", category, value: values[0] },
          ],
        },
      ],
    },
    data: [
      {
        name: "names",
        format: "csv",
        content,
        types: values.map((column) => ({ column, type: "number" })),
      },
    ],
  };
}
