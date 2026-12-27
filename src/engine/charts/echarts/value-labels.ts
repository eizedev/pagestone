// Whether a chart prints the labels of its values (`labels`): of all of them or, where one would
// overlap its neighbour or leave its bar, of none (#283). A chart with some of its values labelled
// reads as if the others were missing. Where they print, the title of the value axis makes room for
// them (#732). The room is measured as the axes lay the chart out.
import { textWidth } from "../../fonts/metrics.ts";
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
import { pointsShown } from "./series.ts";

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
  const size = ctx.theme.size.label;
  if (lineHeight(size) > up) return false;
  return values.every(
    (value) =>
      value === null ||
      textWidth(valueText(ctx, value), size, "regular") + lineHeight(size) / 2 <= across,
  );
}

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
      if (value === null) return;
      const width = textWidth(valueText(ctx, value), size, "regular");
      if ((i + 0.5 + middle) * band - width / 2 >= titleEnd) return;
      // a bar below zero has its label at the zero line, its upper end
      const top = bars ? Math.max(value, 0) : value;
      rise = Math.max(rise, height - (end - top) * unit);
    });
  });
  return rise;
}

/** The share of the chart's width a plot keeps beside the values of its bars, or it prints none. */
const LEAST_PLOT = 1 / 4;

/** ECharts rounds the end of a bar to a whole pixel. */
const BAR_ROUNDING = 1;

/**
 * The room right of the plot that the values beside horizontal bars need to print whole (#743): the
 * plot ends where the longest bar and its value reach the chart's edge. Undefined where the plot
 * would be narrower than LEAST_PLOT.
 */
function roomBeside(ctx: Context, chart: BarChart, room: ValueRoom): number | undefined {
  const { left, start, end } = room;
  let plot = ctx.width - left;
  for (const value of chart.series.flatMap(({ values }) => values)) {
    if (value === null) continue;
    const width = textWidth(valueText(ctx, value), ctx.theme.size.label, "regular");
    const bar = ctx.width - left - VALUE_DISTANCE - width - BAR_ROUNDING;
    // a bar below zero has its label at the zero line, its right end
    const share = (Math.max(value, 0) - start) / (end - start);
    // at the start of the axis only the value itself has to fit
    if (share > 0 || bar < 0) plot = Math.min(plot, share > 0 ? bar / share : bar);
  }
  return plot < ctx.width * LEAST_PLOT ? undefined : ctx.width - left - plot;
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

/** Whether each part of a stacked bar holds its label, which prints inside it. */
function inside(ctx: Context, chart: BarChart, { unit, horizontal }: ValueRoom): boolean {
  const size = ctx.theme.size.label;
  return chart.series.every(({ values }) =>
    values.every((value) => {
      if (value === null || value === 0) return true;
      const length = Math.abs(value) * unit;
      return horizontal
        ? textWidth(valueText(ctx, value), size, "regular") <= length
        : lineHeight(size) <= length;
    }),
  );
}

/**
 * Whether a line or bar chart prints its values: only where each fits its bar or its category, and
 * the points of a line at one category, or the parts of a stacked bar, keep them a line apart. Side
 * by side bars share their category; stacked ones each take it all.
 */
function cartesianLabelled(ctx: Context, chart: LineChart | BarChart, room: ValueRoom): boolean {
  const stacked = chart.type === "bar" && chart.stacked === true;
  const bars = chart.type === "bar" ? room.band * (1 - CATEGORY_GAP) : room.band;
  const each = chart.type === "bar" && !stacked ? bars / chart.series.length : bars;
  const values = chart.series.flatMap((series) => series.values);
  // beside horizontal bars a label runs along the bar, and needs a bar's height
  const fit = room.horizontal
    ? valueLabelsFit(ctx, values, Infinity, each)
    : valueLabelsFit(ctx, values, each, Infinity);
  if (!fit) return false;
  if (chart.type === "line") return apart(ctx, chart, room.unit);
  return !stacked || inside(ctx, chart, room);
}

/** How a chart makes room for its values: by a raised title, and by a plot that ends further left. */
interface LabelRoom {
  readonly shown: boolean;
  readonly rise: number;
  readonly beside: number;
}

const NO_LABELS: LabelRoom = { shown: false, rise: 0, beside: 0 };

/**
 * Whether the chart prints its values, and how far its title and its plot make room for them. The
 * title keeps half a line from a label beside it, as two labels do; where the lower plot could then
 * not hold the labels, it only has to miss them.
 */
export function valueLabelRoom(
  ctx: Context,
  chart: LineChart | BarChart,
  room: ValueRoom,
  { title, plot }: { readonly title: string | undefined; readonly plot: number },
): LabelRoom {
  // ECharts labels the points of a line, and none where it shows none
  if (chart.labels !== true || (chart.type === "line" && !pointsShown(chart))) return NO_LABELS;
  if (chart.type === "bar" && room.horizontal && chart.stacked !== true) {
    const beside = roomBeside(ctx, chart, room);
    const shown = beside !== undefined && cartesianLabelled(ctx, chart, room);
    return shown ? { shown, rise: 0, beside } : NO_LABELS;
  }
  for (const beside of [lineHeight(ctx.theme.size.label) / 2, 0]) {
    const rise = valueLabelRise(ctx, chart, room, title, beside);
    const unit = room.unit * (1 - rise / plot);
    if (cartesianLabelled(ctx, chart, { ...room, unit })) return { shown: true, rise, beside: 0 };
  }
  return NO_LABELS;
}
