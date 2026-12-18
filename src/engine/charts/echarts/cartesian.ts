// Line and bar charts: series of values over a category axis.
import type { BarSeriesOption, LineSeriesOption } from "echarts/charts";
import { categoryText } from "../formats.ts";
import type { BarChart, LineChart } from "../spec.ts";
import { outline, seriesColour, textOn } from "../theme.ts";
import {
  base,
  categoryAxis,
  grid,
  legend,
  legendRows,
  valueAxis,
  valueText,
  type Context,
  type EChartsOption,
} from "./options.ts";

/** A line chart shows its points while there is room for them: up to this many per series. */
const MOST_POINTS_SHOWN = 60;

function lineSeries(ctx: Context, chart: LineChart): LineSeriesOption[] {
  const { theme } = ctx;
  return chart.series.map((series, i) => {
    const colour = seriesColour(theme, i);
    return {
      type: "line",
      name: series.name,
      data: [...series.values],
      silent: true,
      symbol: "circle",
      symbolSize: theme.gap.small * 1.5,
      showSymbol: chart.categories.length <= MOST_POINTS_SHOWN,
      lineStyle: { color: colour, width: theme.stroke.strong },
      itemStyle: { color: colour, ...outline(theme, colour) },
      ...(chart.area ? { areaStyle: { color: colour, opacity: 0.15 } } : {}),
      label: {
        show: chart.labels ?? false,
        position: "top",
        color: theme.text,
        formatter: ({ value }) => valueText(ctx, value),
      },
    };
  });
}

function barSeries(ctx: Context, chart: BarChart): BarSeriesOption[] {
  const { theme } = ctx;
  const outside = chart.horizontal ? "right" : "top";
  return chart.series.map((series, i) => {
    const colour = seriesColour(theme, i);
    return {
      type: "bar",
      name: series.name,
      data: [...series.values],
      silent: true,
      ...(chart.stacked ? { stack: "total" } : {}),
      itemStyle: { color: colour, ...outline(theme, colour) },
      label: {
        show: chart.labels ?? false,
        position: chart.stacked ? "inside" : outside,
        color: chart.stacked ? textOn(theme, colour) : theme.text,
        formatter: ({ value }) => valueText(ctx, value),
      },
    };
  });
}

/** The option of a line or a bar chart. A single series needs no legend. */
export function cartesianOption(ctx: Context, chart: LineChart | BarChart): EChartsOption {
  const names = chart.series.map((series) => series.name);
  const rows = names.length > 1 ? legendRows(ctx, names) : 0;
  const categories = categoryAxis(
    ctx,
    chart.categories.map((c) => categoryText(c, ctx.formats)),
  );
  // a bar's or an area's size shows its value, so it keeps zero; a plain line's position does not
  const values = valueAxis(ctx, chart.type === "line" && chart.area !== true);
  const horizontal = chart.type === "bar" && chart.horizontal === true;
  return {
    ...base(ctx, chart.title),
    grid: grid(ctx, chart.title, rows),
    ...(rows > 0 ? { legend: legend(ctx) } : {}),
    // horizontal bars read from the top, like a table
    xAxis: horizontal ? values : categories,
    yAxis: horizontal ? { ...categories, inverse: true } : values,
    series: chart.type === "line" ? lineSeries(ctx, chart) : barSeries(ctx, chart),
  };
}
