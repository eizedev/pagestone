// The chart block: a chart of a data set's columns, drawn on the server as SVG (charts/). The schema
// lists every field once, and one rule per chart type (CHART_FIELDS) says which of them the type
// needs and which it takes, so validation refuses what a render would. Whether a column is in the
// data set is checked when the block renders (blocks/chart.ts), as a table's columns are.
import { CHART_LIMITS } from "../../charts/limits.ts";
import { CEILINGS } from "../../settings/ceilings.ts";
import { CHART_TYPES } from "../../charts/spec.ts";
import { blockType, flag, object, text } from "../build.ts";
import { columnName, dateFormat, figure, numberFormat, plainName } from "./values.ts";

// a title or a word the chart prints, up to the ceiling of the chart's label limit: the renderer
// checks the operator's limit, so the schema refuses no label a render may take
const words = <const D extends string>(description: D) =>
  ({ ...text(description, CEILINGS["limits.chart.labelLength"].max), minLength: 1 }) as const;

const series = object(
  "A column of values: one line or one set of bars.",
  {
    column: columnName("The column's name in the data set. It holds numbers; empty is a gap."),
    label: words("The series' name in the legend. Default: its name in the data set."),
  },
  ["column"],
);

const target = object(
  "Line and bar: one value the values are measured against, drawn as a thin dashed line with its name and value at its end. The value axis always reaches it.",
  {
    value: figure("The target value."),
    label: words(
      "The word printed before the target value, in the report's language, such as Target.",
    ),
  },
  ["value", "label"],
);

const axisTitle = words(
  "A title of the axis, such as Downtime (min): it names what the axis counts, and its unit.",
);

const valueAxis = object(
  "Line and bar: the value axis. A value outside min and max extends the axis; bars and areas start at 0.",
  {
    title: axisTitle,
    min: { type: "number", description: "Where the axis starts. Bars and areas: 0 or less." },
    max: { type: "number", description: "Where the axis ends. Bars and areas: 0 or more." },
  },
  [],
);

const categoryAxis = object("Line and bar: the category axis.", { title: axisTitle }, []);

/** The fields of a chart block that only some chart types take. */
export type ChartField =
  | "category"
  | "series"
  | "value"
  | "x"
  | "y"
  | "min"
  | "max"
  | "label"
  | "area"
  | "stacked"
  | "horizontal"
  | "donut"
  | "share"
  | "labels"
  | "target"
  | "valueAxis"
  | "categoryAxis";

/** The fields each chart type needs, then the ones it may have besides; it takes no other. */
export const CHART_FIELDS = {
  line: {
    needs: ["category", "series"],
    may: ["area", "labels", "target", "valueAxis", "categoryAxis"],
  },
  bar: {
    needs: ["category", "series"],
    may: ["stacked", "horizontal", "labels", "target", "valueAxis", "categoryAxis"],
  },
  pie: { needs: ["category", "value"], may: ["donut", "share"] },
  gauge: { needs: ["value"], may: ["min", "max", "label"] },
  heatmap: { needs: ["x", "y", "value"], may: ["labels"] },
} as const satisfies Record<
  (typeof CHART_TYPES)[number],
  { needs: readonly ChartField[]; may: readonly ChartField[] }
>;

type Fields = typeof CHART_FIELDS;
type Needs<T extends keyof Fields> = Fields[T]["needs"];
/** The fields a chart type does not take. */
type Refused<T extends keyof Fields> = Exclude<
  ChartField,
  Needs<T>[number] | Fields[T]["may"][number]
>;

/** Every field that only some chart types take. */
export const ALL_CHART_FIELDS = [
  ...new Set(Object.values(CHART_FIELDS).flatMap(({ needs, may }) => [...needs, ...may])),
] as readonly ChartField[];

/**
 * The rule of one chart type: a chart of this type has the fields it needs, and none it does not
 * take. Each field's description is the hint an error gives.
 */
interface FieldRule<T extends keyof Fields> {
  readonly if: {
    readonly required: readonly ["chart"];
    readonly properties: { readonly chart: { readonly const: T } };
  };
  readonly then: {
    readonly required: Needs<T>;
    readonly properties: Record<Needs<T>[number], { readonly description: string }> &
      Record<Refused<T>, { readonly not: object; readonly description: string }>;
  };
}

function fieldRule<const T extends keyof Fields>(type: T): FieldRule<T> {
  const needs: Needs<T> = CHART_FIELDS[type].needs;
  const may: readonly ChartField[] = CHART_FIELDS[type].may;
  const taken: readonly ChartField[] = [...needs, ...may];
  const needed = needs.map((field) => [field, { description: `A ${type} chart needs ${field}.` }]);
  const refused = ALL_CHART_FIELDS.filter((field) => !taken.includes(field)).map((field) => [
    field,
    { not: {}, description: `A ${type} chart takes no ${field}.` },
  ]);
  return {
    if: { required: ["chart"], properties: { chart: { const: type } } },
    then: {
      required: needs,
      properties: Object.fromEntries([...needed, ...refused]) as FieldRule<T>["then"]["properties"],
    },
  };
}

const block = object(
  "A chart of columns of a data set, one row per category in the order of the data, never summed. Which fields each chart type takes is on the charts page.",
  {
    type: blockType("chart"),
    chart: {
      description: "The chart type: `line`, `bar`, `pie`, `gauge` or `heatmap`.",
      enum: CHART_TYPES,
    },
    data: plainName("The name of a data set of the request."),
    title: words("A title above the chart. A report usually prints a heading block instead."),
    category: columnName(
      "Line, bar and pie: the column of the categories or slices, text or dates.",
    ),
    series: {
      type: "array",
      description: `Line and bar: the columns of values, at most the render's limit (limits.chart.series, ${String(CHART_LIMITS.series)} by default), which the renderer checks.`,
      minItems: 1,
      maxItems: CEILINGS["limits.chart.series"].max,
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
    share: flag("Pie: print each slice's share of the whole after its value. Default false."),
    labels: flag("Line, bar and heatmap: print each value. Default false."),
    target,
    valueAxis,
    categoryAxis,
    number: numberFormat,
    date: dateFormat,
  },
  ["type", "chart", "data"],
);

export const chart = {
  ...block,
  // one rule per entry of CHART_FIELDS; chart-fields.test.ts fails for a chart type without one
  allOf: [
    fieldRule("line"),
    fieldRule("bar"),
    fieldRule("pie"),
    fieldRule("gauge"),
    fieldRule("heatmap"),
  ],
} as const;
