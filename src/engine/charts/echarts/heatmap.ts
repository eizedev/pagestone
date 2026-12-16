// Heatmaps: values in a grid of two category axes, as shades from the subtle surface to the accent.
import type { HeatmapSeriesOption } from "echarts/charts";
import { categoryText } from "../formats.ts";
import type { HeatmapChart } from "../spec.ts";
import { textOn, type ChartTheme } from "../theme.ts";
import {
  base,
  categoryAxis,
  grid,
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

/** The option of a heatmap, with its scale below the plot. */
export function heatmapOption(ctx: Context, chart: HeatmapChart): EChartsOption {
  const { theme, formats } = ctx;
  const { min, max } = range(chart);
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
      ...categoryAxis(
        ctx,
        chart.x.map((c) => categoryText(c, formats)),
      ),
      splitArea: { show: false },
    },
    yAxis: {
      ...categoryAxis(
        ctx,
        chart.y.map((c) => categoryText(c, formats)),
      ),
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
