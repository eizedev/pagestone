// Heatmaps: values in a grid of two category axes, as shades from the subtle surface to the accent.
import type { HeatmapSeriesOption } from "echarts/charts";
import { categoryText } from "../formats.ts";
import type { HeatmapChart } from "../spec.ts";
import { textOn, type ChartTheme } from "../theme.ts";
import { distinctLabels, fitLabel, labelWidth, lineHeight } from "./labels.ts";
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
 * The rows and columns as their axes print them: each row in a quarter of the chart's width, as
 * many lines as its height holds; each column in its share of the plot's width; at most two lines.
 */
function axisLabels(ctx: Context, chart: HeatmapChart) {
  const size = ctx.theme.size.label;
  const text = (each: HeatmapChart["x"]) => each.map((c) => categoryText(c, ctx.formats));
  const [columns, rows] = [text(chart.x), text(chart.y)];
  const rowHeight = plotHeight(ctx, chart.title, 1) / Math.max(rows.length, 1);
  const rowLines = Math.min(2, Math.max(1, Math.floor(rowHeight / lineHeight(size))));
  const y = distinctLabels(
    rows,
    rows.map((name) => fitLabel(name, ctx.width / 4, size, rowLines)),
    "/y",
  );
  const left = Math.max(0, ...y.map((label) => labelWidth(label, size))) + LABEL_MARGIN;
  const width = (ctx.width - ctx.theme.gap.medium - left) / Math.max(columns.length, 1);
  const x = distinctLabels(
    columns,
    columns.map((name) => fitLabel(name, width, size, 2)),
    "/x",
  );
  return { x, y };
}

/** The option of a heatmap, with its scale below the plot. */
export function heatmapOption(ctx: Context, chart: HeatmapChart): EChartsOption {
  const { theme, formats } = ctx;
  const { min, max } = range(chart);
  const labels = axisLabels(ctx, chart);
  const series: HeatmapSeriesOption = {
    type: "heatmap",
    silent: true,
    data: cells(theme, chart, min, max),
    itemStyle: { borderColor: theme.page, borderWidth: theme.stroke.thin },
    label: { show: chart.labels ?? false, formatter: ({ value }) => valueText(ctx, value) },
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
