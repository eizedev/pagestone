// Line and bar charts: series of values over a category axis.
import type { BarSeriesOption, LineSeriesOption } from "echarts/charts";
import { categoryKey, categoryText } from "../formats.ts";
import { CHART_VALUE_MIN } from "../limits.ts";
import type { BarChart, LineChart } from "../spec.ts";
import { outline, seriesColour, seriesMark, textOn } from "../theme.ts";
import { axisLabels, labelWidth, type AxisLabels } from "./labels.ts";
import { cartesianLabelled } from "./value-labels.ts";
import {
  axisTitle,
  brokenFoot,
  endDigits,
  endLabels,
  fixedEnds,
  horizontalBars,
  spanOf,
  titleRoom,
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
  valueText,
  type Context,
  type EChartsOption,
} from "./options.ts";

/** A line chart shows its points while there is room for them: up to this many per series. */
const MOST_POINTS_SHOWN = 60;

/**
 * The dash of series `index`, one per round of colours (seriesMark): solid, then dashed, then dotted,
 * then solid again. The lengths are those ECharts gives "dashed" and "dotted" at the width of a line,
 * written out so that a line's wider casing keeps them and its gaps stay gaps.
 */
function dash(theme: Context["theme"], index: number): "solid" | number[] {
  const width = theme.stroke.strong;
  const dashes = ["solid", [4 * width, 2 * width], [width, width]] as const;
  const kind = dashes[seriesMark(theme, index).round % dashes.length] ?? "solid";
  return kind === "solid" ? kind : [...kind];
}

/**
 * Under each line whose colour lacks contrast against the page, a wider line in color.line.strong,
 * so it stands out from the page by 3:1 like the outline of a bar (WCAG 2.2, 1.4.11). It has no
 * name, so the legend leaves it out, and all of them lie under every line. It takes the line's dash.
 */
function casings(ctx: Context, chart: LineChart): LineSeriesOption[] {
  const { theme } = ctx;
  return chart.series.flatMap((series, i) =>
    outline(theme, seriesColour(theme, i)).borderWidth === 0
      ? []
      : [
          {
            type: "line",
            data: [...series.values],
            silent: true,
            symbol: "none",
            lineStyle: {
              color: theme.lineStrong,
              width: theme.stroke.strong + 2 * theme.stroke.thin,
              type: dash(theme, i),
            },
          },
        ],
  );
}

function lineSeries(
  ctx: Context,
  chart: LineChart,
  names: readonly string[],
  labelled: boolean,
): LineSeriesOption[] {
  const { theme } = ctx;
  const lines = chart.series.map((series, i): LineSeriesOption => {
    const colour = seriesColour(theme, i);
    const { symbol } = seriesMark(theme, i);
    return {
      type: "line",
      name: names[i] ?? series.name,
      data: [...series.values],
      silent: true,
      symbol,
      symbolSize: theme.gap.small * 1.5,
      showSymbol: chart.categories.length <= MOST_POINTS_SHOWN,
      lineStyle: {
        color: colour,
        width: theme.stroke.strong,
        type: dash(theme, i),
      },
      itemStyle: { color: colour, ...outline(theme, colour) },
      ...(chart.area ? { areaStyle: { color: colour, opacity: 0.15 } } : {}),
      label: {
        show: labelled,
        position: "top",
        color: theme.text,
        formatter: ({ value }) => valueText(ctx, value),
      },
    };
  });
  return [...casings(ctx, chart), ...lines];
}

function barSeries(
  ctx: Context,
  chart: BarChart,
  names: readonly string[],
  labelled: boolean,
): BarSeriesOption[] {
  const { theme } = ctx;
  const outside = chart.horizontal ? "right" : "top";
  return chart.series.map((series, i) => {
    const colour = seriesColour(theme, i);
    return {
      type: "bar",
      name: names[i] ?? series.name,
      data: [...series.values],
      silent: true,
      ...(chart.stacked ? { stack: "total" } : {}),
      itemStyle: { color: colour, ...outline(theme, colour) },
      label: {
        show: labelled,
        position: chart.stacked ? "inside" : outside,
        color: chart.stacked ? textOn(theme, colour) : theme.text,
        formatter: ({ value }) => valueText(ctx, value),
      },
    };
  });
}

/** The intervals ECharts divides a value axis into, about. */
const AXIS_SPLITS = 5;

/**
 * The smallest and the largest value the value axis spans: of a stacked bar chart the sums per
 * category, positive and negative ones apart, as ECharts stacks them.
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
  return { min, max };
}

/**
 * The fraction digits the labels of the axis need to tell its steps apart: those of ECharts' step
 * over the span, from zero unless the axis is fitted. With fewer, the labels of values such as
 * 0.001 to 0.002 repeat (#282).
 */
function axisDigits({ min, max }: Extent): number {
  const span = max - min;
  if (!(span > 0)) return 0;
  // a step is 1, 2, 3 or 5 times a power of ten; the tolerance keeps log10 of 0.001 at 3
  return Math.max(0, Math.ceil(-Math.log10(niceStep(span / AXIS_SPLITS)) - 1e-9));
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

/** The widest label of the value axis, at ECharts' steps over its span. */
function valueLabelWidth(ctx: Context, { min: low, max: high }: Extent, digits: number) {
  const format = ctx.formats.axis(digits);
  const size = ctx.theme.size.label;
  if (!(high > low)) return labelWidth(format(high), size);
  const step = niceStep((high - low) / AXIS_SPLITS);
  const first = Math.floor(low / step);
  const last = Math.min(Math.ceil(high / step), first + 2 * AXIS_SPLITS);
  let widest = 0;
  for (let k = first; k <= last; k += 1)
    widest = Math.max(widest, labelWidth(format(k * step), size));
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
 * The plot's width, about: the chart's, less the labels of the axis up its side, which beside
 * horizontal bars take up to a quarter of it.
 */
function plotWidth(ctx: Context, chart: LineChart | BarChart, valueWidth: number): number {
  const side = horizontalBars(chart) ? ctx.width / 4 : valueWidth;
  return ctx.width - ctx.theme.gap.medium - side - LABEL_MARGIN;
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
 * The length of one unit of value along the value axis: the plot's length over the span ECharts'
 * axis rounds out to, at its steps. Beside horizontal bars the plot loses up to a quarter of the
 * chart's width to the category labels.
 */
function valueUnit(ctx: Context, chart: LineChart | BarChart, rows: number, span: Extent): number {
  const { gap } = ctx.theme;
  const length = horizontalBars(chart)
    ? (ctx.width * 3) / 4 - gap.medium - LABEL_MARGIN
    : plotOf(ctx, chart, rows);
  const range = span.max - span.min;
  if (!(range > 0)) return Infinity;
  const step = niceStep(range / AXIS_SPLITS);
  return length / (Math.ceil(span.max / step) * step - Math.floor(span.min / step) * step);
}

/** The plot's height, about, with the room of the axis titles taken off. */
function plotOf(ctx: Context, chart: LineChart | BarChart, rows: number): number {
  const { above, below } = titleRoom(ctx, chart);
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
 * The span of the value axis. A bar's or an area's size shows its value, so its axis keeps zero; a
 * plain line's position does not, so its axis spans the values where it can be read. Each end the
 * caller set takes its place (spanOf).
 */
function valueSpan(ctx: Context, chart: LineChart | BarChart, values: Extent): Extent {
  const fits = chart.type === "line" && chart.area !== true && fitsValues(ctx, values);
  const fromZero = { min: Math.min(values.min, 0), max: Math.max(values.max, 0) };
  return spanOf(chart, values, fits ? values : fromZero);
}

/**
 * Both axes: the value axis over `span`, at its steps, with the ends the caller set; the category
 * axis with its labels; each with its title. An axis that does not start at 0 leaves out the base
 * line, as brokenFoot marks it instead.
 */
function axes(ctx: Context, chart: LineChart | BarChart, rows: number, span: Extent) {
  const values = extentOf(chart);
  const ends = fixedEnds(chart, values);
  const fitted = span.min > 0 || span.max < 0;
  // ECharts rounds an end it is not given out to a step: values from 0.5 still start at 0
  const step = span.max > span.min ? niceStep((span.max - span.min) / AXIS_SPLITS) : 1;
  const start = ends.min ?? (fitted ? Math.floor(span.min / step) * step : span.min);
  const end = ends.max ?? (fitted ? Math.ceil(span.max / step) * step : span.max);
  const broken = start > 0 || end < 0;
  const digits = Math.max(axisDigits(span), endDigits(ends));
  const width = valueLabelWidth(ctx, span, digits);
  const band = categoryBand(ctx, chart, rows, width);
  const horizontal = horizontalBars(chart);
  const category = categoryAxis(ctx, categoryLabels(ctx, chart, band));
  const across = plotWidth(ctx, chart, width);
  return {
    band,
    broken,
    value: {
      ...valueAxis(
        ctx,
        fitted,
        digits,
        ends.min === undefined && ends.max === undefined
          ? undefined
          : endLabels(ends, start, end, step),
      ),
      ...ends,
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
  const { band, broken, value, category } = axes(ctx, chart, rows, span);
  const horizontal = horizontalBars(chart);
  const unit = valueUnit(ctx, chart, rows, span);
  const shown = cartesianLabelled(ctx, chart, { band, unit, horizontal });
  const series =
    chart.type === "line"
      ? lineSeries(ctx, chart, names, shown)
      : barSeries(ctx, chart, names, shown);
  return {
    ...base(ctx, chart.title),
    grid: grid(ctx, chart.title, rows, titleRoom(ctx, chart)),
    // the legend names the series with their markers; a line's casing has no name and stays out of it
    ...(rows > 0 ? { legend: { ...legend(ctx), data: legendItems(ctx, chart, names) } } : {}),
    // horizontal bars read from the top, like a table
    xAxis: horizontal ? value : category,
    yAxis: horizontal ? category : value,
    series: broken ? [...series, brokenFoot(ctx, span.min)] : series,
  };
}
