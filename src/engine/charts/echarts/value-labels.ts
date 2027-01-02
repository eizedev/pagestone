// Which values of a chart print as labels (`labels`). The points of a line, and the cells of a
// heatmap, have one size or stand on one line: where one label would overlap its neighbour or leave
// its cell, none prints (#283). A bar has a room of its own, so only the values without room stay
// out, and a warning counts them (#797). Where labels print, the title of the value axis makes room
// for them (#732). The room is measured as the axes lay the chart out.
import { textWidth } from "../../fonts/metrics.ts";
import { warning } from "../../warnings.ts";
import type { BarChart, LineChart } from "../spec.ts";
import { labelWidth, lineHeight } from "./labels.ts";
import {
  BAR_GAP,
  freeOfBars,
  pointSize,
  VALUE_DISTANCE,
  valueText,
  type Context,
} from "./options.ts";
import { pointsShown, type Printed } from "./series.ts";

/**
 * Whether the label of every value fits a room `across` wide and `up` high, with half a line
 * between two labels side by side, as between the labels of an axis.
 */
export function valueLabelsFit(
  ctx: Context,
  values: readonly (number | null)[],
  across: number,
  up: number,
): boolean {
  if (lineHeight(ctx.theme.size.label) > up) return false;
  return values.every((value) => value === null || fitsAcross(ctx, value, across));
}

/** How wide the label of a value prints. */
const valueWidth = (ctx: Context, value: number): number =>
  textWidth(valueText(ctx, value), ctx.theme.size.label, "regular");

/** Whether the label of a value fits a room `across` wide, with half a line to the next one. */
const fitsAcross = (ctx: Context, value: number, across: number): boolean =>
  valueWidth(ctx, value) + lineHeight(ctx.theme.size.label) / 2 <= across;

/** The share of a category kept free of value labels, so that those of two categories stay apart. */
const CATEGORY_GAP = 0.2;

/** The room of a line or bar chart's values: a category's along its axis, a unit of value along its own. */
export interface ValueRoom {
  /** A category's share of its axis. */
  readonly band: number;
  /** The length of one unit of value along the value axis. */
  readonly unit: number;
  /** The value the value axis starts at, its lowest grid line. */
  readonly start: number;
  /** The value the value axis ends at, its highest grid line. */
  readonly end: number;
  /** Bars along the value axis to the right, their categories down the side. */
  readonly horizontal: boolean;
  /** Where the plot starts, right of the category labels beside horizontal bars. */
  readonly left: number;
}

/** The middle of the bar of series `k` of `count`, in categories from the middle of its own. */
function barMiddle(k: number, count: number): number {
  const width = (1 - freeOfBars(count)) / (count + BAR_GAP * (count - 1));
  return (k - (count - 1) / 2) * (1 + BAR_GAP) * width;
}

/**
 * How far the value labels at the title of the value axis reach above the plot, where the title
 * stands: 0 where none does. The title moves up by as much, and the plot gives the room (#732), so
 * the title keeps the distance to the label that it has to the plot.
 * `title` is the text as it prints, from the axis on; a label within `beside` of its end is at it.
 */
function valueLabelRise(
  ctx: Context,
  chart: LineChart | BarChart,
  { band, unit, end, horizontal }: ValueRoom,
  title: string | undefined,
  beside: number,
  printed: Printed,
): number {
  if (title === undefined || horizontal || (chart.type === "bar" && chart.stacked === true))
    return 0;
  const size = ctx.theme.size.label;
  const titleEnd = labelWidth(title, size) + beside;
  const bars = chart.type === "bar";
  const height = lineHeight(size) + VALUE_DISTANCE + (bars ? 0 : pointSize(ctx) / 2);
  let rise = 0;
  chart.series.forEach(({ values }, k) => {
    const middle = bars ? barMiddle(k, chart.series.length) : 0;
    values.forEach((value, i) => {
      if (value === null || !printed(k, i)) return;
      const width = valueWidth(ctx, value);
      if ((i + 0.5 + middle) * band - width / 2 >= titleEnd) return;
      // a bar below zero has its label at the zero line, its upper end
      const top = bars ? Math.max(value, 0) : value;
      rise = Math.max(rise, height - (end - top) * unit);
    });
  });
  return rise;
}

/** The share of the chart's width a plot keeps beside the values of its bars. */
const LEAST_PLOT = 1 / 4;

/** ECharts rounds the end of a bar to a whole pixel. */
const BAR_ROUNDING = 1;

/**
 * The width the plot may have at most for the value beside a horizontal bar to print whole (#743):
 * there the bar and its value reach the chart's edge.
 */
function plotBeside(ctx: Context, { left, start, end }: ValueRoom, value: number): number {
  const bar = ctx.width - left - VALUE_DISTANCE - valueWidth(ctx, value) - BAR_ROUNDING;
  // a bar below zero has its label at the zero line, its right end
  const share = (Math.max(value, 0) - start) / (end - start);
  // at the start of the axis only the value itself has to fit
  if (share > 0) return bar / share;
  return bar < 0 ? bar : Infinity;
}

/** Whether the points of the series at one category stay a line apart, so their labels do not overlap. */
function apart(ctx: Context, chart: LineChart, unit: number): boolean {
  const line = lineHeight(ctx.theme.size.label);
  return chart.categories.every((_, i) => {
    const at = chart.series.flatMap(({ values }) => (values[i] === null ? [] : [values[i] ?? 0]));
    at.sort((a, b) => a - b);
    return at.every((value, k) => k === 0 || (value - (at[k - 1] ?? value)) * unit >= line);
  });
}

/** Whether a line chart prints its values: only where each fits its category and its points keep a line apart. */
const lineLabelled = (ctx: Context, chart: LineChart, { band, unit }: ValueRoom): boolean =>
  valueLabelsFit(
    ctx,
    chart.series.flatMap(({ values }) => values),
    band,
    Infinity,
  ) && apart(ctx, chart, unit);

/**
 * Whether the value of a bar has room. Side by side bars share their category, and each keeps to
 * its share; a stacked bar takes it all, and each part holds its value inside. A part of 0 has no
 * length, and its value prints where it would be.
 */
function barFits(ctx: Context, chart: BarChart, room: ValueRoom, value: number): boolean {
  const { band, unit, horizontal } = room;
  const stacked = chart.stacked === true;
  const thick = (band * (1 - CATEGORY_GAP)) / (stacked ? 1 : chart.series.length);
  const line = lineHeight(ctx.theme.size.label);
  const length = value === 0 ? Infinity : Math.abs(value) * unit;
  // beside horizontal bars a label runs along the bar, and needs a bar's height
  if (!horizontal) return fitsAcross(ctx, value, thick) && (!stacked || line <= length);
  if (line > thick) return false;
  return stacked
    ? valueWidth(ctx, value) <= length
    : plotBeside(ctx, room, value) >= ctx.width * LEAST_PLOT;
}

/** How a chart makes room for its values: by a raised title, and by a plot that ends further left. */
interface LabelRoom {
  readonly printed: Printed;
  readonly rise: number;
  readonly beside: number;
}

const NO_LABELS: LabelRoom = { printed: () => false, rise: 0, beside: 0 };

/** The values of the bars that print, and a warning with the number of those that have no room. */
function barLabels(
  ctx: Context,
  chart: BarChart,
  room: ValueRoom,
  title: string | undefined,
): LabelRoom {
  const fit = chart.series.map(({ values }) =>
    values.map((value) => value !== null && barFits(ctx, chart, room, value)),
  );
  const printed: Printed = (k, i) => fit[k]?.[i] === true;
  const values = chart.series.flatMap((series) => series.values).filter((value) => value !== null);
  const missing = values.length - fit.flat().filter(Boolean).length;
  if (missing > 0) {
    const message = `The bars have no room for ${String(missing)} of ${String(values.length)} values, which are left out.`;
    ctx.warn(warning("chart-values-skipped", message, "/labels"));
  }
  const gap = lineHeight(ctx.theme.size.label) / 2;
  const rise = valueLabelRise(ctx, chart, room, title, gap, printed);
  if (!room.horizontal || chart.stacked === true) return { printed, rise, beside: 0 };
  const whole = ctx.width - room.left;
  const plot = chart.series
    .flatMap((series, k) => series.values.filter((_, i) => printed(k, i)))
    .reduce<number>((least, value) => Math.min(least, plotBeside(ctx, room, value ?? 0)), whole);
  return { printed, rise, beside: whole - plot };
}

/**
 * Which values the chart prints, and how far its title and its plot make room for them. The title
 * keeps half a line from a label beside it, as two labels do; where the lower plot could then not
 * hold the labels of a line, it only has to miss them.
 */
export function valueLabelRoom(
  ctx: Context,
  chart: LineChart | BarChart,
  room: ValueRoom,
  { title, plot }: { readonly title: string | undefined; readonly plot: number },
): LabelRoom {
  if (chart.labels !== true) return NO_LABELS;
  if (chart.type === "bar") return barLabels(ctx, chart, room, title);
  // ECharts labels the points of a line, and none where it shows none
  if (!pointsShown(chart)) return NO_LABELS;
  const printed = () => true;
  for (const beside of [lineHeight(ctx.theme.size.label) / 2, 0]) {
    const rise = valueLabelRise(ctx, chart, room, title, beside, printed);
    const unit = room.unit * (1 - rise / plot);
    if (lineLabelled(ctx, chart, { ...room, unit })) return { printed, rise, beside: 0 };
  }
  return NO_LABELS;
}
