// The parts every ECharts option of Pagestone shares: the page's font and colours, the title, the
// legend and the axes. Every value comes from the chart theme or the caller's checked chart, and
// every text ECharts prints comes from a format function or is a label as it is. No option sets
// `rich`, a string formatter or a template: those would read a label's `{` and `|` as markup.
import type { ComposeOption } from "echarts/core";
import type {
  BarSeriesOption,
  CustomSeriesOption,
  GaugeSeriesOption,
  HeatmapSeriesOption,
  LineSeriesOption,
  PieSeriesOption,
} from "echarts/charts";
import type {
  GridComponentOption,
  LegendComponentOption,
  TitleComponentOption,
  VisualMapComponentOption,
} from "echarts/components";
import { textWidth } from "../../fonts/metrics.ts";
import type { Warn } from "../../warnings.ts";
import type { ChartFormats } from "../formats.ts";
import type { ChartTheme } from "../theme.ts";
import { distinctLabels, fitLabel, lineHeight, type AxisLabels } from "./labels.ts";

/** An ECharts option with the parts Pagestone registers. */
export type EChartsOption = ComposeOption<
  | LineSeriesOption
  | BarSeriesOption
  | CustomSeriesOption
  | PieSeriesOption
  | GaugeSeriesOption
  | HeatmapSeriesOption
  | GridComponentOption
  | LegendComponentOption
  | TitleComponentOption
  | VisualMapComponentOption
>;

/**
 * What every option builder needs: the theme, the formats, the size in CSS pixels, and what takes
 * a warning at a part of the chart, such as `/categories`.
 */
export interface Context {
  readonly theme: ChartTheme;
  readonly formats: ChartFormats;
  readonly width: number;
  readonly height: number;
  readonly warn: Warn;
}

/** A value as the number format shows it; ECharts hands values over as numbers or lists of them. */
export function valueText(ctx: Context, value: unknown): string {
  const number: unknown = Array.isArray(value) ? (value as unknown[]).at(-1) : value;
  return typeof number === "number" ? ctx.formats.number(number) : "";
}

/** The dash a chart prints in its middle when it has no values to draw. */
const NOTHING = "\u2013";

/**
 * `option` of a chart with no values, such as a line over a data set with no rows: its frame, and
 * a dash in the middle, so the empty chart does not read as a chart that failed to draw.
 */
export function withNothing(ctx: Context, option: EChartsOption): EChartsOption {
  const { theme } = ctx;
  const titles = option.title === undefined ? [] : [option.title].flat();
  const dash = {
    text: NOTHING,
    left: "center",
    top: "middle",
    textStyle: { color: theme.muted, fontFamily: theme.fontFamily, fontSize: theme.size.value },
  };
  return { ...option, title: [...titles, dash] };
}

/** The room above the plot: the title's line and a gap, or a gap alone. */
export function top(ctx: Context, title: string | undefined): number {
  const { size, gap } = ctx.theme;
  return title === undefined ? gap.medium : size.title * 2 + gap.medium;
}

/** The options of every chart: no animation, no interaction, the page's font and colours. */
export function base(ctx: Context, title: string | undefined): EChartsOption {
  const { theme } = ctx;
  return {
    animation: false,
    useUTC: true,
    color: [...theme.series],
    textStyle: { fontFamily: theme.fontFamily, fontSize: theme.size.label, color: theme.text },
    ...(title === undefined
      ? {}
      : {
          title: {
            text: title,
            left: 0,
            top: 0,
            padding: 0,
            borderColor: theme.line,
            textStyle: {
              color: theme.text,
              fontFamily: theme.fontFamily,
              fontSize: theme.size.title,
              fontWeight: theme.bold,
              width: ctx.width,
              overflow: "truncate",
            },
          },
        }),
  };
}

/** The series names as the legend prints them: one line in a third of the width, all distinct. */
export function legendNames(ctx: Context, names: readonly string[]): readonly string[] {
  const shown = names.map((name) => fitLabel(name, ctx.width / 3, ctx.theme.size.label, 1));
  return distinctLabels(names, shown, "/series", ctx.warn);
}

/**
 * The room under the last line of a legend, as a share of the label size. ECharts takes a line to be
 * as high as its label size and centres the text on it, so letters such as g reach below the line,
 * where the edge of the chart cut them (#795).
 */
const LEGEND_FOOT = 0.25;

/** A legend below the plot, one line per row of series, of the names legendNames fitted. */
export function legend(ctx: Context): LegendComponentOption {
  const { theme } = ctx;
  return {
    type: "plain",
    bottom: theme.size.label * LEGEND_FOOT,
    left: "center",
    padding: 0,
    itemGap: theme.gap.medium,
    itemWidth: theme.size.label,
    itemHeight: theme.size.label,
    icon: "rect",
    borderColor: theme.line,
    textStyle: { color: theme.text, fontSize: theme.size.label },
  };
}

/**
 * How many lines the legend of `names` takes, laid out as ECharts lays out a plain legend, each
 * name at most `widest` wide: a third of the chart's width, as legendNames fits a series' name.
 */
export function legendRows(
  ctx: Context,
  names: readonly string[],
  widest: number = ctx.width / 3,
): number {
  const { size, gap } = ctx.theme;
  let rows = 0;
  let line = Infinity;
  for (const name of names) {
    const text = Math.min(textWidth(name, size.label, "regular"), widest);
    const item = size.label + gap.small + text;
    if (line + gap.medium + item > ctx.width) [rows, line] = [rows + 1, item];
    else line += gap.medium + item;
  }
  return rows;
}

/**
 * The room below the plot for a legend of `rows` lines: each with a gap, and one more gap, which
 * also holds the legend's foot.
 */
export function legendRoom(ctx: Context, rows: number): number {
  const { size, gap } = ctx.theme;
  return rows === 0 ? gap.medium : rows * (size.label + gap.medium) + gap.medium;
}

/** The gap between an axis and its labels, ECharts' default, set here so the room counts it. */
export const LABEL_MARGIN = 8;

/** The gap between a bar or a point and its value, ECharts' default, set here so the room counts it. */
export const VALUE_DISTANCE = 5;

/** The room between two bars side by side, as a share of a bar. */
export const BAR_GAP = 0.1;

/** The share of a category that `count` bars side by side leave free: less, the more there are. */
export function freeOfBars(count: number): number {
  return Math.max(0.35 - 0.04 * count, 0.15);
}

/** The gaps between bars and between categories, set so that a value label's place is known. */
export function barGaps(count: number) {
  return {
    barGap: `${String(BAR_GAP * 100)}%`,
    barCategoryGap: `${String(Math.round(freeOfBars(count) * 100))}%`,
  };
}

/** How large a line chart draws the mark of a point. */
export const pointSize = (ctx: Context): number => ctx.theme.gap.small * 1.5;

/**
 * An axis of categories with its labels as axisLabels fitted them, at their interval, so ECharts
 * neither shortens nor leaves out any.
 */
export function categoryAxis(ctx: Context, { labels, interval }: AxisLabels) {
  const { theme } = ctx;
  return {
    type: "category" as const,
    data: [...labels],
    axisLine: { lineStyle: { color: theme.lineStrong, width: theme.stroke.thin } },
    axisTick: { show: false },
    axisLabel: {
      color: theme.muted,
      fontSize: theme.size.label,
      margin: LABEL_MARGIN,
      interval,
      // the first label always prints, and on an axis of every label the last too: their place
      // is kept free by axisLabels, so ECharts must not drop them as touching
      showMinLabel: true,
      ...(interval === 0 ? { showMaxLabel: true } : {}),
    },
  };
}

/** The lowest and the highest value a chart shows. */
export interface Extent {
  readonly min: number;
  readonly max: number;
}

/**
 * The step ECharts' axis takes for `rough`: 1, 2, 3, 5 or 10 times a power of ten, chosen as its
 * nice numbers are ("Nice Numbers for Graph Labels", Graphics Gems). ECharts also rounds the step
 * to its decimals; the labels, rounded by the format, do not show that last digit.
 */
export function niceStep(rough: number): number {
  let power = 10 ** Math.floor(Math.log10(rough));
  // log10 rounds up just below a power of ten, as ECharts' quantityExponent corrects
  if (rough / power >= 10) power *= 10;
  const f = rough / power;
  return power * (f < 1.5 ? 1 : f < 2.5 ? 2 : f < 4 ? 3 : f < 7 ? 5 : 10);
}

/**
 * An axis of values, with grid lines and the axis number format, which shows exactly `digits`
 * fraction digits on every label. It starts at zero, unless `fit`: then it spans the values, so a
 * line of values close together, such as availability between 99.7 and 100 %, shows how they change.
 * `labels`, where given, are the values that get a label (endLabels), in place of every step; where
 * they touch, the one beside the first or the last gives way, and ECharts hides what still overlaps.
 */
export function valueAxis(ctx: Context, fit: boolean, digits: number, labels?: number[]) {
  const { theme } = ctx;
  return {
    type: "value" as const,
    scale: fit,
    axisLine: { show: false },
    axisTick: { show: false },
    splitLine: { lineStyle: { color: theme.line, width: theme.stroke.thin } },
    axisLabel: {
      color: theme.muted,
      fontSize: theme.size.label,
      margin: LABEL_MARGIN,
      hideOverlap: true,
      ...(labels === undefined
        ? {}
        : { customValues: labels, showMinLabel: true, showMaxLabel: true }),
      formatter: ctx.formats.axis(digits),
    },
  };
}

/**
 * The plot's height, about: the chart's, less the title, the legend of `rows` lines and a line of
 * axis labels below it.
 */
export function plotHeight(ctx: Context, title: string | undefined, rows: number): number {
  const below = lineHeight(ctx.theme.size.label) + LABEL_MARGIN;
  return ctx.height - top(ctx, title) - legendRoom(ctx, rows) - below;
}

/**
 * The plot's place inside the chart; the axis labels count into it, and `room`: that of axis titles
 * above and below it, and right of it that of the values `beside` its bars or of the target's label,
 * which the last label of the axis may share.
 */
export function grid(
  ctx: Context,
  title: string | undefined,
  legendRows: number,
  room: { above: number; below: number; beside?: number } = { above: 0, below: 0 },
): GridComponentOption {
  const bounds = {
    left: 0,
    right: ctx.theme.gap.medium,
    top: top(ctx, title) + room.above,
    bottom: legendRoom(ctx, legendRows) + room.below,
  };
  return {
    ...bounds,
    right: Math.max(bounds.right, room.beside ?? 0),
    outerBounds: bounds,
    outerBoundsContain: "axisLabel",
  };
}
