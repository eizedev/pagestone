// The parts every ECharts option of Pagestone shares: the page's font and colours, the title, the
// legend and the axes. Every value comes from the chart theme or the caller's checked chart, and
// every text ECharts prints comes from a format function or is a label as it is. No option sets
// `rich`, a string formatter or a template: those would read a label's `{` and `|` as markup.
import type { ComposeOption } from "echarts/core";
import type {
  BarSeriesOption,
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
import type { ChartFormats } from "../formats.ts";
import type { ChartTheme } from "../theme.ts";

/** An ECharts option with the parts Pagestone registers. */
export type EChartsOption = ComposeOption<
  | LineSeriesOption
  | BarSeriesOption
  | PieSeriesOption
  | GaugeSeriesOption
  | HeatmapSeriesOption
  | GridComponentOption
  | LegendComponentOption
  | TitleComponentOption
  | VisualMapComponentOption
>;

/** What every option builder needs: the theme, the formats and the size in CSS pixels. */
export interface Context {
  readonly theme: ChartTheme;
  readonly formats: ChartFormats;
  readonly width: number;
  readonly height: number;
}

/** A value as the number format shows it; ECharts hands values over as numbers or lists of them. */
export function valueText(ctx: Context, value: unknown): string {
  const number: unknown = Array.isArray(value) ? (value as unknown[]).at(-1) : value;
  return typeof number === "number" ? ctx.formats.number(number) : "";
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

/** A legend below the plot, one line per row of series; names too long for a third are shortened. */
export function legend(ctx: Context): LegendComponentOption {
  const { theme } = ctx;
  return {
    type: "plain",
    bottom: 0,
    left: "center",
    padding: 0,
    itemGap: theme.gap.medium,
    itemWidth: theme.size.label,
    itemHeight: theme.size.label,
    icon: "rect",
    borderColor: theme.line,
    textStyle: {
      color: theme.text,
      fontSize: theme.size.label,
      width: ctx.width / 3,
      overflow: "truncate",
    },
  };
}

/** How many lines the legend of `names` takes, laid out as ECharts lays out a plain legend. */
export function legendRows(ctx: Context, names: readonly string[]): number {
  const { size, gap } = ctx.theme;
  let rows = 0;
  let line = Infinity;
  for (const name of names) {
    const text = Math.min(textWidth(name, size.label, "regular"), ctx.width / 3);
    const item = size.label + gap.small + text;
    if (line + gap.medium + item > ctx.width) [rows, line] = [rows + 1, item];
    else line += gap.medium + item;
  }
  return rows;
}

/** The room below the plot for a legend of `rows` lines. */
function legendRoom(ctx: Context, rows: number): number {
  const { size, gap } = ctx.theme;
  return rows === 0 ? gap.medium : rows * (size.label + gap.medium) + gap.medium;
}

const axisText = (ctx: Context) => ({
  color: ctx.theme.muted,
  fontSize: ctx.theme.size.label,
  width: ctx.width / 4,
  overflow: "truncate" as const,
  hideOverlap: true,
});

/** An axis of categories; ECharts leaves out labels that would overlap. */
export function categoryAxis(ctx: Context, labels: readonly string[]) {
  const { theme } = ctx;
  return {
    type: "category" as const,
    data: [...labels],
    axisLine: { lineStyle: { color: theme.lineStrong, width: theme.stroke.thin } },
    axisTick: { show: false },
    axisLabel: axisText(ctx),
  };
}

/**
 * An axis of values, with grid lines and the number format, which shows up to `digits` fraction
 * digits where its steps need more. It starts at zero, unless `fit`: then it spans the values, so a
 * line of values close together, such as availability between 99.7 and 100 %, shows how they change.
 */
export function valueAxis(ctx: Context, fit: boolean, digits: number) {
  const { theme } = ctx;
  return {
    type: "value" as const,
    scale: fit,
    axisLine: { show: false },
    axisTick: { show: false },
    splitLine: { lineStyle: { color: theme.line, width: theme.stroke.thin } },
    axisLabel: { ...axisText(ctx), formatter: ctx.formats.axis(digits) },
  };
}

/** The plot's place inside the chart; the axis labels count into it. */
export function grid(
  ctx: Context,
  title: string | undefined,
  legendRows: number,
): GridComponentOption {
  return {
    left: 0,
    right: ctx.theme.gap.medium,
    top: top(ctx, title),
    bottom: legendRoom(ctx, legendRows),
    outerBoundsMode: "same",
    outerBoundsContain: "axisLabel",
  };
}
