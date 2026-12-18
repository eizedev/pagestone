// Heatmaps: values in a grid of two category axes, as shades from the subtle surface to the accent.
import type { HeatmapSeriesOption } from "echarts/charts";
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
  plotHeight,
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

function range(chart: HeatmapChart): { min: number; max: number } {
  let [min, max] = [Infinity, -Infinity];
  for (const value of chart.values.flat()) {
    if (value === null) continue;
    [min, max] = [Math.min(min, value), Math.max(max, value)];
  }
  return min <= max ? { min, max } : { min: 0, max: 0 };
}

/** The cells with a value, each with a label colour that stands out from its shade. */
function cells(theme: ChartTheme, chart: HeatmapChart, min: number, max: number) {
  return chart.values.flatMap((row, y) =>
    row.flatMap((value, x) => {
      if (value === null) return [];
      const shade = mix(theme.subtle, theme.accent, max > min ? (value - min) / (max - min) : 0);
      return [{ value: [x, y, value], label: { color: textOn(theme, shade) } }];
    }),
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

/** The option of a heatmap, with its scale below the plot. */
export function heatmapOption(ctx: Context, chart: HeatmapChart): EChartsOption {
  const { theme, formats } = ctx;
  const { min, max } = range(chart);
  const labels = axisLabelsOf(ctx, chart);
  const series: HeatmapSeriesOption = {
    type: "heatmap",
    silent: true,
    data: cells(theme, chart, min, max),
    itemStyle: { borderColor: theme.page, borderWidth: theme.stroke.thin },
    label: {
      show:
        chart.labels === true &&
        valueLabelsFit(ctx, chart.values.flat(), labels.cell.across, labels.cell.up),
      formatter: ({ value }) => valueText(ctx, value),
    },
  };
  return {
    ...base(ctx, chart.title),
    grid: grid(ctx, chart.title, 1),
    xAxis: {
      ...categoryAxis(ctx, labels.x),
      splitArea: { show: false },
    },
    yAxis: {
      ...categoryAxis(ctx, labels.y),
      inverse: true,
    },
    visualMap: {
      type: "continuous",
      // a heatmap of no cells has no scale to show
      show: chart.x.length > 0 && chart.y.length > 0,
      min,
      max: max > min ? max : min + 1,
      calculable: false,
      orient: "horizontal",
      left: "center",
      bottom: 0,
      itemWidth: theme.size.label,
      itemHeight: ctx.width / 4,
      text: [formats.number(max), formats.number(min)],
      textGap: theme.gap.small,
      textStyle: { color: theme.text, fontSize: theme.size.label },
      inRange: { color: [theme.subtle, theme.accent] },
      outOfRange: { color: [theme.line] },
      borderColor: theme.line,
    },
    series: [series],
  };
}
