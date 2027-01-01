// Line and bar charts: their axes, their layout and their option. series.ts draws the lines and bars.
import { categoryKey, categoryText } from "../formats.ts";
import { CHART_VALUE_MIN } from "../limits.ts";
import type { BarChart, LineChart } from "../spec.ts";
import { seriesMark } from "../theme.ts";
import { axisLabels, labelWidth, type AxisLabels } from "./labels.ts";
import { barSeries, lineSeries } from "./series.ts";
import { hasTarget, targetLine, targetRoom } from "./target.ts";
import { valueLabelRoom } from "./value-labels.ts";
import {
  axisTitle,
  brokenFoot,
  endDigits,
  endLabels,
  fixedEnds,
  horizontalBars,
  spanOf,
  titleRoom,
  type Ends,
} from "./axes.ts";
import {
  base,
  categoryAxis,
  grid,
  LABEL_MARGIN,
  legend,
  legendNames,
  legendRows,
  niceStep,
  type Extent,
  plotHeight,
  valueAxis,
  type Context,
  type EChartsOption,
} from "./options.ts";

/** The intervals ECharts divides a value axis into, about. */
const AXIS_SPLITS = 5;

/** What the value axis spans, and the step between its labels. */
interface AxisSpan extends Extent {
  readonly step: number;
  /** Widened from values all the same, so ECharts would choose other ends and steps (#740). */
  readonly widened: boolean;
}

/**
 * The smallest and the largest value the value axis spans: of a stacked bar chart the sums per
 * category, positive and negative ones apart, as ECharts stacks them. The target counts as a value of
 * its own, so the axis always reaches it.
 */
function extentOf(chart: LineChart | BarChart): Extent {
  let min = Infinity;
  let max = -Infinity;
  const stacked = chart.type === "bar" && chart.stacked === true;
  chart.categories.forEach((_, i) => {
    let below = 0;
    let above = 0;
    for (const series of chart.series) {
      const value = series.values[i];
      if (value === null || value === undefined) continue;
      if (!stacked) [min, max] = [Math.min(min, value), Math.max(max, value)];
      else if (value < 0) below += value;
      else above += value;
    }
    if (stacked) [min, max] = [Math.min(min, below), Math.max(max, above)];
  });
  const { target } = chart;
  if (target !== undefined && hasTarget(chart))
    [min, max] = [Math.min(min, target.value), Math.max(max, target.value)];
  return { min, max };
}

/**
 * The fraction digits the labels of the axis need to tell its steps apart. With fewer, the labels
 * of values such as 0.001 to 0.002 repeat (#282).
 */
function axisDigits(step: number): number {
  // a step is 1, 2, 3 or 5 times a power of ten; the tolerance keeps log10 of 0.001 at 3
  return Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));
}

/**
 * Whether a plain line's axis can span its values and still be read: the values differ by at least
 * CHART_VALUE_MIN, below which ECharts can show no labels, and the number format shows each label
 * of that axis, at ECharts' steps, as a text of its own. Otherwise the axis starts at zero, as an
 * area's does, so values that differ only by rounding, such as 0.3 and 0.1 + 0.2, draw a flat line
 * (#263).
 */
function fitsValues(ctx: Context, { min, max }: Extent): boolean {
  const span = max - min;
  if (!(span >= CHART_VALUE_MIN)) return false;
  const step = niceStep(span / AXIS_SPLITS);
  const first = Math.floor(min / step);
  // about five steps. Counted from 0, not from `first`: for values such as 1e13 and 1e13 + 0.004,
  // `first` is past the integers a number holds exactly, and adding 1 would not change it
  const count = Math.ceil(max / step) - first;
  if (!(count <= 2 * AXIS_SPLITS)) return false;
  const labels = new Set<string>();
  for (let k = 0; k <= count; k += 1) labels.add(ctx.formats.number((first + k) * step));
  return labels.size === count + 1;
}

/** The widest label of the value axis, at the steps over its span. */
function valueLabelWidth(ctx: Context, { min: low, max: high, step }: AxisSpan, digits: number) {
  const format = ctx.formats.axis(digits);
  const size = ctx.theme.size.label;
  if (!(high > low)) return labelWidth(format(high), size);
  const first = Math.floor(low / step);
  // counted from 0, as fitsValues() does
  const count = Math.min(Math.ceil(high / step) - first, 2 * AXIS_SPLITS);
  let widest = 0;
  for (let k = 0; k <= count; k += 1)
    widest = Math.max(widest, labelWidth(format((first + k) * step), size));
  return widest;
}

/**
 * The room of one category along its axis: a share of the plot's height beside horizontal bars, of
 * the plot's width below the plot.
 */
function categoryBand(
  ctx: Context,
  chart: LineChart | BarChart,
  rows: number,
  valueWidth: number,
): number {
  const count = Math.max(chart.categories.length, 1);
  return horizontalBars(chart)
    ? plotOf(ctx, chart, rows) / count
    : plotWidth(ctx, chart, valueWidth) / count;
}

/**
 * The plot's width, about: the chart's, less the label of the target and the labels of the axis up its
 * side, which beside horizontal bars take up to a quarter of it.
 */
function plotWidth(ctx: Context, chart: LineChart | BarChart, valueWidth: number): number {
  const side = horizontalBars(chart) ? ctx.width / 4 : valueWidth;
  return ctx.width - rightOf(ctx, chart) - side - LABEL_MARGIN;
}

/**
 * The categories as their axis prints them (axisLabels): below the plot each with its share of the
 * plot's width, beside horizontal bars with its share of the plot's height and a quarter of the
 * chart's width.
 */
function categoryLabels(ctx: Context, chart: LineChart | BarChart, band: number): AxisLabels {
  const names = chart.categories.map((c) => categoryText(c, ctx.formats));
  const room = { band, stacked: horizontalBars(chart), side: ctx.width / 4 };
  return axisLabels(
    names,
    room,
    ctx.theme.size.label,
    "/categories",
    ctx.warn,
    chart.categories.map(categoryKey),
  );
}

/**
 * The length of one unit of value along the value axis up the chart: the plot's height over the span
 * ECharts' axis rounds out to, at its steps.
 */
function valueUnit(
  ctx: Context,
  chart: LineChart | BarChart,
  rows: number,
  { min, max, step }: AxisSpan,
): number {
  if (!(max > min)) return Infinity;
  const steps = Math.ceil(max / step) - Math.floor(min / step);
  return plotOf(ctx, chart, rows) / (steps * step);
}

/** The room right of the plot: a gap, or the target's label. */
const rightOf = (ctx: Context, chart: LineChart | BarChart): number =>
  Math.max(ctx.theme.gap.medium, targetRoom(ctx, chart).right);

/** The room above and below the plot that the axis titles and the target's label take. */
function aroundPlot(ctx: Context, chart: LineChart | BarChart): { above: number; below: number } {
  const { above, below } = titleRoom(ctx, chart);
  return { above: above + targetRoom(ctx, chart).above, below };
}

/** The plot's height, about, with the room of the axis titles and the target's label taken off. */
function plotOf(ctx: Context, chart: LineChart | BarChart, rows: number): number {
  const { above, below } = aroundPlot(ctx, chart);
  return plotHeight(ctx, chart.title, rows) - above - below;
}

/** The rows of the legend: none for a single series. */
function legendRowsOf(ctx: Context, names: readonly string[]): number {
  return names.length > 1 ? legendRows(ctx, names) : 0;
}

/**
 * Whether the chart stays readable with its legend: the plot keeps at least a third of the
 * chart's height. A chart never drops its legend; a columns block stacks instead (#283).
 */
export function legendFits(ctx: Context, chart: LineChart | BarChart): boolean {
  const names = legendNames(
    ctx,
    chart.series.map((series) => series.name),
  );
  return plotOf(ctx, chart, legendRowsOf(ctx, names)) >= ctx.height / 3;
}

/**
 * The legend's items: for a line chart each with the marker of its points, whose shape tells apart
 * series that share a colour; for bars the legend's swatch.
 */
function legendItems(ctx: Context, chart: LineChart | BarChart, names: readonly string[]) {
  return names.map((name, i) =>
    chart.type === "line" ? { name, icon: seriesMark(ctx.theme, i).symbol } : { name },
  );
}

/**
 * The span of an axis whose values are all the same and leave it no width: upwards from the value,
 * or downwards from a `max` the caller set. Zeros get the span to 1, at one step, which suits counts
 * such as incidents; any other value half its size, as ECharts gives it.
 */
function widened(chart: LineChart | BarChart, { min, max }: Extent): AxisSpan {
  const size = Math.max(Math.abs(min), Math.abs(max));
  const width = size === 0 ? 1 : size / 2;
  const step = size === 0 ? 1 : niceStep(width / AXIS_SPLITS);
  return chart.valueAxis?.max === undefined
    ? { min, max: max + width, step, widened: true }
    : { min: min - width, max, step, widened: true };
}

/**
 * The span of the value axis. A bar's or an area's size shows its value, so its axis keeps zero; a
 * plain line's position does not, so its axis spans the values where it can be read. Each end the
 * caller set takes its place (spanOf).
 */
function valueSpan(ctx: Context, chart: LineChart | BarChart, values: Extent): AxisSpan {
  const fits = chart.type === "line" && chart.area !== true && fitsValues(ctx, values);
  const fromZero = { min: Math.min(values.min, 0), max: Math.max(values.max, 0) };
  const span = spanOf(chart, values, fits ? values : fromZero);
  const width = span.max - span.min;
  // a chart without values keeps its empty span: ECharts draws it no axis
  if (values.min <= values.max && width < CHART_VALUE_MIN) return widened(chart, span);
  return { ...span, step: width > 0 ? niceStep(width / AXIS_SPLITS) : 1, widened: false };
}

/**
 * Where the plot starts and ends beside horizontal bars: right of the widest category label, and a
 * gap before the chart's edge, each with room for the half of the outer value label (`ends`) that
 * stands beyond the axis.
 */
function plotSides(
  ctx: Context,
  chart: LineChart | BarChart,
  categories: readonly string[],
  ends: readonly string[],
): { left: number; right: number } {
  const size = ctx.theme.size.label;
  const widest = Math.max(0, ...categories.map((label) => labelWidth(label, size)));
  const [first = 0, last = 0] = ends.map((label) => labelWidth(label, size) / 2);
  return {
    left: Math.max(widest + LABEL_MARGIN, first),
    right: Math.max(rightOf(ctx, chart), ctx.theme.gap.medium + last),
  };
}

/**
 * Where the value axis from `start` to `end` starts, ends and has its labels, as far as ECharts does
 * not choose it: all of it for a widened span, whose grid lines stand at the labels alone.
 */
function axisPlaces(ends: Ends, start: number, end: number, span: AxisSpan) {
  if (!span.widened && ends.min === undefined && ends.max === undefined) return {};
  const labels = endLabels(ends, start, end, span.step);
  if (!span.widened) return { labels, axis: ends };
  const axisTick = { show: false, customValues: labels };
  return { labels, axis: { min: labels[0] ?? start, max: labels.at(-1) ?? end, axisTick } };
}

/**
 * Both axes: the value axis over `span`, at its steps, with the ends the caller set; the category
 * axis with its labels; each with its title. An axis that does not start at 0 leaves out the base
 * line, as brokenFoot marks it instead.
 */
function axes(ctx: Context, chart: LineChart | BarChart, rows: number, span: AxisSpan) {
  const values = extentOf(chart);
  const ends = fixedEnds(chart, values);
  const fitted = span.min > 0 || span.max < 0;
  // ECharts rounds an end it is not given out to a step: values from 0.5 still start at 0
  const { step } = span;
  const start = ends.min ?? Math.floor(span.min / step) * step;
  const end = ends.max ?? Math.ceil(span.max / step) * step;
  const broken = start > 0 || end < 0;
  const digits = Math.max(axisDigits(step), endDigits(ends));
  const width = valueLabelWidth(ctx, span, digits);
  const band = categoryBand(ctx, chart, rows, width);
  const horizontal = horizontalBars(chart);
  const category = categoryAxis(ctx, categoryLabels(ctx, chart, band));
  const across = plotWidth(ctx, chart, width);
  const places = axisPlaces(ends, start, end, span);
  return {
    band,
    broken,
    start,
    end,
    ...plotSides(ctx, chart, category.data, [start, end].map(ctx.formats.axis(digits))),
    value: {
      ...valueAxis(ctx, fitted, digits, places.labels),
      ...places.axis,
      ...axisTitle(ctx, chart.valueAxis?.title, { up: !horizontal, width: across }),
    },
    category: {
      ...category,
      ...(broken ? { axisLine: { show: false } } : {}),
      ...(horizontal ? { inverse: true } : {}),
      ...axisTitle(ctx, chart.categoryAxis?.title, {
        up: horizontal,
        width: across,
        inverse: horizontal,
        apart: targetRoom(ctx, chart).above,
      }),
    },
  };
}

/** The option of a line or a bar chart. */
export function cartesianOption(ctx: Context, chart: LineChart | BarChart): EChartsOption {
  const names = legendNames(
    ctx,
    chart.series.map((series) => series.name),
  );
  const rows = legendRowsOf(ctx, names);
  const span = valueSpan(ctx, chart, extentOf(chart));
  const { band, broken, start, end, left, right, value, category } = axes(ctx, chart, rows, span);
  const horizontal = horizontalBars(chart);
  const unit = horizontal
    ? (ctx.width - left - right) / (end - start)
    : valueUnit(ctx, chart, rows, span);
  const room = { band, unit, start, end, horizontal, left };
  const { printed, rise, beside } = valueLabelRoom(ctx, chart, room, {
    title: value.name,
    plot: plotOf(ctx, chart, rows),
  });
  const around = aroundPlot(ctx, chart);
  // the title below the axis keeps to the plot that the values beside the bars leave
  const across = { up: false, width: ctx.width - left - beside };
  const under =
    beside > ctx.theme.gap.medium
      ? { ...value, ...axisTitle(ctx, chart.valueAxis?.title, across) }
      : value;
  // the title of the value axis stands above the labels that would reach it
  const raised = rise > 0;
  const upright = raised ? { ...value, nameGap: ctx.theme.gap.small + rise } : value;
  const series =
    chart.type === "line"
      ? lineSeries(ctx, chart, names, printed)
      : barSeries(ctx, chart, names, printed);
  return {
    ...base(ctx, chart.title),
    grid: grid(ctx, chart.title, rows, {
      ...around,
      above: around.above + rise,
      beside: Math.max(beside, targetRoom(ctx, chart).right),
    }),
    // the legend names the series with their markers; a line's casing has no name and stays out of it
    ...(rows > 0 ? { legend: { ...legend(ctx), data: legendItems(ctx, chart, names) } } : {}),
    // horizontal bars read from the top, like a table
    xAxis: horizontal ? under : category,
    yAxis: horizontal ? category : upright,
    series: [...series, ...targetLine(ctx, chart), ...(broken ? [brokenFoot(ctx, span.min)] : [])],
  };
}
