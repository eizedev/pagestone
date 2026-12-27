// Heatmaps: values in a grid of two category axes, in steps of shades from the subtle surface to
// the accent above 0 and to color.chart.negative below it (#294).
import type { HeatmapSeriesOption } from "echarts/charts";
import type { VisualMapComponentOption } from "echarts/components";
import { categoryKey, categoryText } from "../formats.ts";
import type { HeatmapChart } from "../spec.ts";
import { textOn, type ChartTheme } from "../theme.ts";
import { axisLabels, labelWidth } from "./labels.ts";
import { valueLabelsFit } from "./value-labels.ts";
import {
  base,
  categoryAxis,
  grid,
  LABEL_MARGIN,
  niceStep,
  plotHeight,
  type Extent,
  valueText,
  type Context,
  type EChartsOption,
} from "./options.ts";

/** The colour at `t` (0 to 1) between two six-digit hex colours, mixed as ECharts mixes its scale. */
function mix(from: string, to: string, t: number): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const parts = [0, 1, 2].map((i) => {
    const value = Math.round(channel(from, i) + (channel(to, i) - channel(from, i)) * t);
    return value.toString(16).padStart(2, "0");
  });
  return `#${parts.join("")}`;
}

function range(chart: HeatmapChart): Extent {
  let [min, max] = [Infinity, -Infinity];
  for (const value of chart.values.flat()) {
    if (value === null) continue;
    [min, max] = [Math.min(min, value), Math.max(max, value)];
  }
  return min <= max ? { min, max } : { min: 0, max: 0 };
}

/**
 * The shade of `value`. Values above 0 run from the subtle surface to the accent, values below 0
 * to color.chart.negative, so the colour always says the sign. Values on one side run from the
 * value nearest 0 in the subtle surface to the farthest in full colour. Values on both sides take
 * the subtle surface at 0 and reach full colour at the same distance from it on each side, so that
 * equal amounts look equally strong.
 */
function shade(theme: ChartTheme, { min, max }: Extent, value: number): string {
  if (min < 0 && max >= 0) {
    const reach = Math.max(-min, max);
    return value < 0
      ? mix(theme.subtle, theme.negative, -value / reach)
      : mix(theme.subtle, theme.accent, value / reach);
  }
  const span = max > min ? max - min : 1;
  return max < 0
    ? mix(theme.subtle, theme.negative, (max - value) / span)
    : mix(theme.subtle, theme.accent, (value - min) / span);
}

/** One step of the scale: the values from `from` up to below `to`, in one shade. */
interface Step {
  readonly from: number;
  readonly to: number;
  readonly colour: string;
  readonly label: string;
}

/** The fewest and the most steps the scale aims at: fewer where their labels need the room. */
const MOST_STEPS = 6;
const FEWEST_STEPS = 2;

/**
 * The span of the scale: `extent`, or its largest value alone where the values differ only by
 * rounding, as 0.3 and 0.1 + 0.2 do. Up to eight units of a number's last place: whole numbers up to
 * CHART_VALUE_MAX stay apart.
 */
function scaleSpan({ min, max }: Extent): Extent {
  const rounding = 4 * Number.EPSILON * Math.max(Math.abs(min), Math.abs(max));
  return max - min > rounding ? { min, max } : { min: max, max };
}

/** The width of a step in the legend: its swatch, the gap to its label and the gap to the next. */
function stepWidth(ctx: Context, label: string): number {
  const size = ctx.theme.size.label;
  return size * 1.6 + ctx.theme.gap.small + labelWidth(label, size) + ctx.theme.gap.medium;
}

/**
 * The steps of the scale: about `count` of them, at the step ECharts' axis would take, so that each
 * bound is a round number and 0 is one where the values cross it. Each step takes the shade of its
 * middle and is labelled with its bounds in the chart's number format. Values that differ only by
 * rounding share one step, as equal ones do.
 */
function stepsOf(ctx: Context, extent: Extent, count: number): Step[] {
  const span = scaleSpan(extent);
  const { min, max } = span;
  const size = niceStep((max - min) / count || Math.abs(max) || 1);
  const digits = Math.max(0, Math.ceil(-Math.log10(size) - 1e-9));
  const format = ctx.formats.axis(digits);
  // the shades reach as far as the values do: on both sides of 0 as far as the larger side, so
  // that steps of equal amounts below and above 0 take equally strong shades
  const reach = Math.max(-min, max);
  const [low, high] = min < 0 && max >= 0 ? [-reach, reach] : [min, max];
  const steps: Step[] = [];
  // the steps' count of the bounds, rounded first, as 0.3 / 0.05 is 5.999999999999999
  const index = (value: number) => Number((value / size).toFixed(9));
  const first = Math.floor(index(min));
  // counted from 0, not from `first`: past the integers a number holds exactly, adding 1 changes nothing
  const spanned = Math.max(1, Math.ceil(index(max)) - first);
  for (let k = 0; k < spanned; k += 1) {
    // rounded to the step's digits, so that 3 * 0.1 is the bound 0.3 the legend prints
    const [from, to] = [first + k, first + k + 1].map((n) =>
      Number((n * size).toFixed(digits)),
    ) as [number, number];
    const middle = Math.min(high, Math.max(low, (from + to) / 2));
    const label = `${format(from)} \u2013 ${format(to)}`;
    steps.push({ from, to, colour: shade(ctx.theme, span, middle), label });
  }
  // a rounded bound can lie just inside the values, and a cell outside every step would print empty
  return steps.map((step, i) => ({
    ...step,
    from: i === 0 ? Math.min(step.from, extent.min) : step.from,
    to: i === steps.length - 1 ? Math.max(step.to, extent.max) : step.to,
  }));
}

/** The steps of the scale, and whether their legend fits in one line under the plot. */
interface Scale {
  readonly steps: Step[];
  readonly inLine: boolean;
}

/**
 * The steps of the scale, as many as fit their labels in one line under the plot. Where even the
 * fewest do not, as in a narrow chart with long numbers, the legend lists them one per line.
 */
function scale(ctx: Context, extent: Extent): Scale {
  const fits = (steps: Step[]) =>
    steps.reduce((sum, step) => sum + stepWidth(ctx, step.label), 0) <= ctx.width;
  for (let count = MOST_STEPS; count > FEWEST_STEPS; count -= 1) {
    const steps = stepsOf(ctx, extent, count);
    if (fits(steps)) return { steps, inLine: true };
  }
  const steps = stepsOf(ctx, extent, FEWEST_STEPS);
  return { steps, inLine: fits(steps) };
}

/** The step `value` falls in: from its lower bound up to below its upper, the last up to it. */
function stepOf(steps: readonly Step[], value: number): Step | undefined {
  return steps.find((step) => value >= step.from && value < step.to) ?? steps.at(-1);
}

/** The steps as ECharts' pieces: each from its lower bound, the last up to and with its upper. */
function pieces(steps: readonly Step[]) {
  return steps.map(({ from, to, colour, label }, i) =>
    i === steps.length - 1
      ? { gte: from, lte: to, color: colour, label }
      : { gte: from, lt: to, color: colour, label },
  );
}

/** The cells with a value, each with a label colour that stands out from its step's shade. */
function cells(theme: ChartTheme, chart: HeatmapChart, steps: readonly Step[]) {
  return chart.values.flatMap((row, y) =>
    row.flatMap((value, x) => {
      if (value === null) return [];
      const colour = stepOf(steps, value)?.colour ?? theme.subtle;
      return [{ value: [x, y, value], label: { color: textOn(theme, colour) } }];
    }),
  );
}

/** The cells nobody gives, at their place: drawn in the page colour with a dash. */
function missing(chart: HeatmapChart) {
  return chart.values.flatMap((row, y) =>
    row.flatMap((value, x) => (value === null ? [{ value: [x, y, 0] }] : [])),
  );
}

/**
 * The rows and columns as their axes print them (axisLabels): each row with its share of the
 * plot's height and a quarter of the chart's width, each column with its share of the plot's width.
 */
function axisLabelsOf(ctx: Context, chart: HeatmapChart) {
  const size = ctx.theme.size.label;
  const side = ctx.width / 4;
  const text = (each: HeatmapChart["x"]) => each.map((c) => categoryText(c, ctx.formats));
  const [columns, rows] = [text(chart.x), text(chart.y)];
  const rowBand = plotHeight(ctx, chart.title, 1) / Math.max(rows.length, 1);
  const y = axisLabels(
    rows,
    { band: rowBand, stacked: true, side },
    size,
    "/y",
    ctx.warn,
    chart.y.map(categoryKey),
  );
  const left = Math.max(0, ...y.labels.map((label) => labelWidth(label, size))) + LABEL_MARGIN;
  const band = (ctx.width - ctx.theme.gap.medium - left) / Math.max(columns.length, 1);
  const x = axisLabels(
    columns,
    { band, stacked: false, side },
    size,
    "/x",
    ctx.warn,
    chart.x.map(categoryKey),
  );
  return { x, y, cell: { across: band, up: rowBand } };
}

/**
 * The scale as ECharts' visual maps: the steps, with their legend in one line under the plot, one
 * step per line, or none (`rows` 0); and the missing cells in the page colour, with no swatch.
 */
function scaleLegend(
  ctx: Context,
  steps: readonly Step[],
  rows: number,
): VisualMapComponentOption[] {
  const { theme } = ctx;
  const inLine = rows === 1;
  return [
    {
      type: "piecewise",
      seriesIndex: 0,
      show: rows > 0,
      pieces: pieces(steps),
      orient: inLine ? "horizontal" : "vertical",
      left: inLine ? "center" : 0,
      bottom: 0,
      itemWidth: theme.size.label * 1.6,
      itemHeight: theme.size.label,
      itemGap: theme.gap.medium,
      itemSymbol: "rect",
      textGap: theme.gap.small,
      textStyle: { color: theme.text, fontSize: theme.size.label },
    },
    { type: "piecewise", seriesIndex: 1, show: false, pieces: [{ value: 0, color: theme.page }] },
  ];
}

/**
 * The option of a heatmap, with its scale below the plot: one swatch per step. A missing cell is a
 * series of its own, outlined in the strong line colour with a dash, so a reader tells it from the
 * lowest value and from the page.
 */
export function heatmapOption(ctx: Context, chart: HeatmapChart): EChartsOption {
  const { theme } = ctx;
  const { steps, inLine } = scale(ctx, range(chart));
  // a heatmap without a single value, or of no cells, has no scale to show
  const shown = chart.values.some((row) => row.some((value) => value !== null));
  const rows = !shown ? 0 : inLine ? 1 : steps.length;
  const labels = axisLabelsOf(ctx, chart);
  const values: HeatmapSeriesOption = {
    type: "heatmap",
    silent: true,
    data: cells(theme, chart, steps),
    itemStyle: { borderColor: theme.page, borderWidth: theme.stroke.thin },
    label: {
      show:
        chart.labels === true &&
        valueLabelsFit(ctx, chart.values.flat(), labels.cell.across, labels.cell.up),
      formatter: ({ value }) => valueText(ctx, value),
    },
  };
  const gaps: HeatmapSeriesOption = {
    type: "heatmap",
    silent: true,
    data: missing(chart),
    itemStyle: { borderColor: theme.lineStrong, borderWidth: theme.stroke.thin },
    label: { show: true, color: theme.muted, formatter: () => "\u2013" },
  };
  return {
    ...base(ctx, chart.title),
    grid: grid(ctx, chart.title, rows),
    xAxis: {
      ...categoryAxis(ctx, labels.x),
      splitArea: { show: false },
    },
    yAxis: {
      ...categoryAxis(ctx, labels.y),
      inverse: true,
    },
    visualMap: scaleLegend(ctx, steps, rows),
    series: [values, gaps],
  };
}
