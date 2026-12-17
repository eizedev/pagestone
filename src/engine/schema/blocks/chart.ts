// The chart block: a chart of a data set's columns, drawn on the server as SVG (charts/). Which
// fields a chart type takes is checked when the block renders (blocks/chart.ts), as a table's
// columns are: the schema lists every field once.
import { CHART_LIMITS } from "../../charts/limits.ts";
import { CHART_TYPES } from "../../charts/spec.ts";
import { blockType, object, text } from "../build.ts";
import { dataSetName } from "../data.ts";
import { columnName, dateFormat, numberFormat } from "./values.ts";

// a title or a word the chart prints: the chart's own label limit
const words = <const D extends string>(description: D) =>
  ({ ...text(description, CHART_LIMITS.labelLength), minLength: 1 }) as const;

const flag = <const D extends string>(description: D) =>
  ({ type: "boolean", description }) as const;

const series = object(
  "A column of values: one line or one set of bars.",
  {
    column: columnName("The column's name in the data set. It holds numbers; empty is a gap."),
    label: words("The series' name in the legend. Default: its name in the data set."),
  },
  ["column"],
);

export const chart = object(
  "A chart of columns of a data set, one row per category in the order of the data, never summed. Which fields each chart type takes is on the blocks page.",
  {
    type: blockType("chart"),
    chart: {
      description: "The chart type: `line`, `bar`, `pie`, `gauge` or `heatmap`.",
      enum: CHART_TYPES,
    },
    data: dataSetName("The name of a data set of the request."),
    title: words("A title above the chart. A report usually prints a heading block instead."),
    category: columnName(
      "Line, bar and pie: the column of the categories or slices, text or dates.",
    ),
    series: {
      type: "array",
      description: `Line and bar: the columns of values, at most ${String(CHART_LIMITS.series)}.`,
      minItems: 1,
      maxItems: CHART_LIMITS.series,
      items: series,
    },
    value: columnName(
      "Pie: the column of each slice's value. Gauge: the column of the value, in the data set's one row. Heatmap: the column of each cell's value.",
    ),
    x: columnName("Heatmap: the column of the columns, left to right."),
    y: columnName("Heatmap: the column of the rows, top to bottom."),
    min: { type: "number", description: "Gauge: the start of the scale. Default 0." },
    max: { type: "number", description: "Gauge: the end of the scale. Default 100." },
    label: words("Gauge: a word under the value, such as Availability."),
    area: flag("Line: fill the area under each line. Default false."),
    stacked: flag("Bar: stack the series instead of placing them side by side. Default false."),
    horizontal: flag("Bar: bars from left to right. Default false."),
    donut: flag("Pie: a ring with a hole in the middle. Default false."),
    labels: flag("Line, bar and heatmap: print each value. Default false."),
    number: numberFormat,
    date: dateFormat,
  },
  ["type", "chart", "data"],
);
