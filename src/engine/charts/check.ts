// Checks a chart from a caller and copies it into the types of spec.ts. The input is untrusted: it
// may come from JSON, so every field is checked for its type, read only as an own property, and
// counted against the limits before anything is laid out. Unknown fields are refused, so a typo
// does not pass silently. Labels are text: control characters other than line breaks go, and
// nothing in a label is read as markup or as a template.
import type { WallTime } from "../data/table.ts";
import {
  defined,
  fields,
  finite,
  flag,
  list,
  partError,
  shape,
  text,
  type Fields,
} from "./fields.ts";
import {
  CHART_DATE_MAX_MS,
  CHART_VALUE_MIN,
  ChartError,
  overChart,
  type ChartLimits,
} from "./limits.ts";
import {
  CHART_TYPES,
  type Category,
  type ChartSpec,
  type ChartType,
  type CategoryAxis,
  type Series,
  type Slice,
  type Target,
  type ValueAxis,
} from "./spec.ts";

function category(value: unknown, what: string, at: string, limits: ChartLimits): Category {
  if (typeof value === "string") return text(value, what, at, limits);
  const { kind, ms } = fields(value, what, ["kind", "ms"]);
  if (kind !== "date" && kind !== "datetime") shape(`${what} must be text or a date.`);
  return { kind, ms: finite(ms, what, at, CHART_DATE_MAX_MS) } satisfies WallTime;
}

function categories(value: unknown, what: string, at: string, limits: ChartLimits): Category[] {
  const items = list(value, what, at, limits.categories, "chart-too-many-categories");
  return items.map((item, i) =>
    category(item, `${what} ${String(i + 1)}`, `${at}/${String(i)}`, limits),
  );
}

function values(value: unknown, what: string, at: string, length: number): (number | null)[] {
  const items = list(value, what, at, length, "chart-shape");
  if (items.length !== length) shape(`${what} must have one value per category.`);
  return items.map((item, i) =>
    item === null ? null : finite(item, `${what}, value ${String(i + 1)}`, `${at}/${String(i)}`),
  );
}

function countValues(count: number, limits: ChartLimits): void {
  if (count > limits.values) {
    throw overChart(
      new ChartError(
        "chart-too-many-values",
        `The chart has more than ${String(limits.values)} values.`,
      ),
      limits.values,
    );
  }
}

function seriesList(value: unknown, length: number, limits: ChartLimits): Series[] {
  const items = list(value, "series", "/series", limits.series, "chart-too-many-series");
  if (items.length === 0) shape("A chart needs at least one series.");
  countValues(items.length * length, limits);
  return items.map((item, i) => {
    const what = `series ${String(i + 1)}`;
    const at = `/series/${String(i)}`;
    const { name, values: data } = fields(item, what, ["name", "values"]);
    return {
      name: text(name, `The name of ${what}`, `${at}/name`, limits),
      values: values(data, what, `${at}/values`, length),
    };
  });
}

const COMMON = ["type", "title"];
const SHARED = ["target", "valueAxis", "categoryAxis"];

/** The fields of each type, its own after the common ones. */
const FIELDS: Readonly<Record<ChartType, readonly string[]>> = {
  line: [...COMMON, "categories", "series", "area", "labels", ...SHARED],
  bar: [...COMMON, "categories", "series", "stacked", "horizontal", "labels", ...SHARED],
  pie: [...COMMON, "slices", "donut", "share"],
  gauge: [...COMMON, "value", "min", "max", "label"],
  heatmap: [...COMMON, "x", "y", "values", "labels"],
};

type Checker = (input: Fields, limits: ChartLimits) => ChartSpec;

/**
 * The value axis the caller set, checked: a title, and a start below its end. Bars and areas show a
 * value by their length, so their axis keeps 0 (`fromZero`): a start above it or an end below it
 * would cut them.
 */
function valueAxis(input: unknown, limits: ChartLimits, fromZero: boolean): ValueAxis | undefined {
  if (input === undefined) return undefined;
  const given = fields(input, "valueAxis", ["title", "min", "max"]);
  const title =
    given.title === undefined
      ? undefined
      : text(given.title, "The value axis title", "/valueAxis/title", limits);
  const min = given.min === undefined ? undefined : finite(given.min, "min", "/valueAxis/min");
  const max = given.max === undefined ? undefined : finite(given.max, "max", "/valueAxis/max");
  if (min !== undefined && max !== undefined && !(min < max)) {
    throw partError("chart-value", "/valueAxis/min", "min", "must be less than max.");
  }
  if (fromZero && min !== undefined && min > 0) {
    throw partError(
      "chart-value",
      "/valueAxis/min",
      "min",
      "must be 0 or less: bars and areas start at 0.",
    );
  }
  if (fromZero && max !== undefined && max < 0) {
    throw partError(
      "chart-value",
      "/valueAxis/max",
      "max",
      "must be 0 or more: bars and areas start at 0.",
    );
  }
  return defined({ title, min, max });
}

/** The category axis the caller set, checked: a title. */
function categoryAxis(input: unknown, limits: ChartLimits): CategoryAxis | undefined {
  if (input === undefined) return undefined;
  const { title } = fields(input, "categoryAxis", ["title"]);
  return defined({
    title:
      title === undefined
        ? undefined
        : text(title, "The category axis title", "/categoryAxis/title", limits),
  });
}

/** The target, checked: a value the axis can show, and its name. */
function target(input: unknown, limits: ChartLimits): Target | undefined {
  if (input === undefined) return undefined;
  const { value, label } = fields(input, "target", ["value", "label"]);
  return {
    value: finite(value, "The target", "/target/value"),
    label: text(label, "The target label", "/target/label", limits),
  };
}

/** The categories, series, target and axes a line and a bar chart share. */
function cartesian(input: Fields, limits: ChartLimits, fromZero: boolean) {
  const cats = categories(input.categories, "categories", "/categories", limits);
  const shared = {
    target: target(input.target, limits),
    valueAxis: valueAxis(input.valueAxis, limits, fromZero),
    categoryAxis: categoryAxis(input.categoryAxis, limits),
  };
  return {
    categories: cats,
    series: seriesList(input.series, cats.length, limits),
    ...defined(shared),
  };
}

function line(input: Fields, limits: ChartLimits): ChartSpec {
  const area = flag(input.area, "area");
  const labels = flag(input.labels, "labels");
  return { type: "line", ...cartesian(input, limits, area === true), ...defined({ area, labels }) };
}

function bar(input: Fields, limits: ChartLimits): ChartSpec {
  const options = {
    stacked: flag(input.stacked, "stacked"),
    horizontal: flag(input.horizontal, "horizontal"),
    labels: flag(input.labels, "labels"),
  };
  return { type: "bar", ...cartesian(input, limits, true), ...defined(options) };
}

function pie(input: Fields, limits: ChartLimits): ChartSpec {
  const items = list(
    input.slices,
    "slices",
    "/slices",
    limits.categories,
    "chart-too-many-categories",
  );
  if (items.length === 0) shape("A pie needs at least one slice.");
  const slices = items.map((item, i): Slice => {
    const what = `slice ${String(i + 1)}`;
    const at = `/slices/${String(i)}`;
    const { label, value } = fields(item, what, ["label", "value"]);
    const size = finite(value, `The value of ${what}`, `${at}/value`);
    if (size < 0)
      throw partError("chart-value", `${at}/value`, `The value of ${what}`, "is negative.");
    return { label: text(label, `The label of ${what}`, `${at}/label`, limits), value: size };
  });
  const options = { donut: flag(input.donut, "donut"), share: flag(input.share, "share") };
  return { type: "pie", slices, ...defined(options) };
}

function gauge(input: Fields, limits: ChartLimits): ChartSpec {
  const min = input.min === undefined ? 0 : finite(input.min, "min", "/min");
  const max = input.max === undefined ? 100 : finite(input.max, "max", "/max");
  // at the end the block set: max alone, below the default 0 of min, is the field at fault
  if (!(min < max)) {
    throw input.min === undefined
      ? partError("chart-value", "/max", "max", "must be greater than min.")
      : partError("chart-value", "/min", "min", "must be less than max.");
  }
  const value = finite(input.value, "value", "/value");
  const label =
    input.label === undefined ? undefined : text(input.label, "label", "/label", limits);
  return { type: "gauge", value, min, max, ...defined({ label }) };
}

function heatmap(input: Fields, limits: ChartLimits): ChartSpec {
  const x = categories(input.x, "x", "/x", limits);
  const y = categories(input.y, "y", "/y", limits);
  countValues(x.length * y.length, limits);
  const rows = list(input.values, "values", "/values", y.length, "chart-shape");
  if (rows.length !== y.length) shape("values must have one row per y.");
  const grid = rows.map((row, i) =>
    values(row, `values row ${String(i + 1)}`, `/values/${String(i)}`, x.length),
  );
  const labels = flag(input.labels, "labels");
  return { type: "heatmap", x, y, values: grid, ...defined({ labels }) };
}

const CHECKERS: Readonly<Record<ChartType, Checker>> = { line, bar, pie, gauge, heatmap };

/** Every number a chart's scale spans: its values, its target, and the ends of a gauge or a value axis. */
function scaleValues(chart: ChartSpec): (number | null | undefined)[] {
  switch (chart.type) {
    case "line":
    case "bar":
      return [
        ...chart.series.flatMap((series) => series.values),
        chart.target?.value,
        chart.valueAxis?.min,
        chart.valueAxis?.max,
      ];
    case "pie":
      return chart.slices.map((slice) => slice.value);
    case "gauge":
      return [chart.min, chart.max, chart.value];
    case "heatmap":
      return chart.values.flat();
  }
}

/**
 * Refuses a chart whose values are all 0 or smaller than CHART_VALUE_MIN, but not all 0: its scale
 * could show no labels. A small value beside larger ones, such as the remainder of a sum, draws.
 */
function checkScale(chart: ChartSpec): void {
  const largest = scaleValues(chart).reduce<number>(
    (most, value) => Math.max(most, Math.abs(value ?? 0)),
    0,
  );
  if (largest > 0 && largest < CHART_VALUE_MIN) {
    throw new ChartError(
      "chart-value",
      `The values of the chart must reach at least ${String(CHART_VALUE_MIN)} in size, or all be 0.`,
    );
  }
}

/**
 * The chart, checked and copied, or a ChartError: chart-shape for a wrong field, chart-value for a
 * number that cannot be drawn, and a limit's code for a chart over it.
 */
export function checkChart(input: unknown, limits: ChartLimits): ChartSpec {
  const { type } = fields(input, "A chart");
  if (!CHART_TYPES.includes(type as ChartType))
    shape("The chart type is not one of the types that can be drawn.");
  const known = fields(input, "A chart", FIELDS[type as ChartType]);
  const chart = CHECKERS[type as ChartType](known, limits);
  checkScale(chart);
  const title =
    known.title === undefined ? undefined : text(known.title, "title", "/title", limits);
  return { ...chart, ...defined({ title }) };
}
