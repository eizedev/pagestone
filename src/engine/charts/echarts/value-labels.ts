// Whether a chart prints the labels of its values (`labels`): of all of them or, where one would
// overlap its neighbour or leave its bar, of none (#283). A chart with some of its values labelled
// reads as if the others were missing. The room is measured as the axes lay the chart out.
import { textWidth } from "../../fonts/metrics.ts";
import type { BarChart, LineChart } from "../spec.ts";
import { labelWidth, lineHeight } from "./labels.ts";
import { valueText, type Context } from "./options.ts";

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

/** The share of a category ECharts leaves free between bars of two categories: its default, 20%. */
const BAR_CATEGORY_GAP = 0.2;

/** The room of a line or bar chart's values: a category's along its axis, a unit of value along its own. */
export interface ValueRoom {
  /** A category's share of its axis. */
  readonly band: number;
  /** The length of one unit of value along the value axis. */
  readonly unit: number;
  /** The value the value axis ends at, its highest grid line. */
  readonly end: number;
  /** Bars along the value axis to the right, their categories down the side. */
  readonly horizontal: boolean;
}

/** The gap between a bar or a point and its value, ECharts' default, set here so the room counts it. */
export const VALUE_DISTANCE = 5;

/** How large a line chart draws the mark of a point. */
export const pointSize = (ctx: Context): number => ctx.theme.gap.small * 1.5;

/**
 * How far the value labels under the title of the value axis reach above the plot, where the title
 * stands: 0 where none does. The title moves up by as much, and the plot gives the room (#732). A
 * label is taken as wide as its bar or its category, which it never leaves (cartesianLabelled).
 */
export function valueLabelRise(ctx: Context, chart: LineChart | BarChart, room: ValueRoom): number {
  const { band, unit, end, horizontal } = room;
  const title = chart.valueAxis?.title?.trim() ?? "";
  if (title === "" || horizontal || (chart.type === "bar" && chart.stacked === true)) return 0;
  const size = ctx.theme.size.label;
  const titleEnd = labelWidth(title, size);
  const bars = chart.type === "bar";
  const height = lineHeight(size) + VALUE_DISTANCE + (bars ? 0 : pointSize(ctx) / 2);
  let rise = 0;
  chart.series.forEach(({ values }, k) => {
    // where the bar of this series starts in its category; the point of a line has all of it
    const from = bars
      ? BAR_CATEGORY_GAP / 2 + ((1 - BAR_CATEGORY_GAP) * k) / chart.series.length
      : 0;
    values.forEach((value, i) => {
      if (value === null || (i + from) * band >= titleEnd) return;
      // a bar below zero has its label at the zero line, its upper end
      const top = bars ? Math.max(value, 0) : value;
      rise = Math.max(rise, height - (end - top) * unit);
    });
  });
  return rise;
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
export function cartesianLabelled(
  ctx: Context,
  chart: LineChart | BarChart,
  room: ValueRoom,
): boolean {
  if (chart.labels !== true) return false;
  const stacked = chart.type === "bar" && chart.stacked === true;
  // ECharts leaves a fifth of each category free around its bars (barCategoryGap), which touch
  const bars = chart.type === "bar" ? room.band * (1 - BAR_CATEGORY_GAP) : room.band;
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
