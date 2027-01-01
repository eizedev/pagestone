// The series of a line and of a bar chart: their colours, dashes, markers and value labels.
import type { BarSeriesOption, LineSeriesOption } from "echarts/charts";
import type { BarChart, LineChart } from "../spec.ts";
import { outline, seriesColour, seriesMark, textOn } from "../theme.ts";
import { clearOfTarget } from "./target.ts";
import { barGaps, pointSize, VALUE_DISTANCE, valueText, type Context } from "./options.ts";

/** A line chart shows its points while there is room for them: up to this many per series. */
const MOST_POINTS_SHOWN = 60;

/** Whether a line chart shows its points, and with them the labels of their values. */
export const pointsShown = (chart: LineChart) => chart.categories.length <= MOST_POINTS_SHOWN;

/** Whether the value of series `k` at category `i` prints as a label. */
export type Printed = (k: number, i: number) => boolean;

/** The values of series `k` as ECharts takes them; one that does not print has no label. */
const valuesOf = (values: readonly (number | null)[], k: number, printed: Printed) =>
  values.map((value, i) =>
    value === null || printed(k, i) ? value : { value, label: { show: false } },
  );

/**
 * The dash of series `index`, one per round of colours (seriesMark): solid, then dashed, then dotted,
 * then solid again. The lengths are those ECharts gives "dashed" and "dotted" at the width of a line,
 * written out so that a line's wider casing keeps them and its gaps stay gaps.
 */
function dash(theme: Context["theme"], index: number): "solid" | number[] {
  const width = theme.stroke.strong;
  const dashes = ["solid", [4 * width, 2 * width], [width, width]] as const;
  const kind = dashes[seriesMark(theme, index).round % dashes.length] ?? "solid";
  return kind === "solid" ? kind : [...kind];
}

/**
 * Under each line whose colour lacks contrast against the page, a wider line in color.line.strong,
 * so it stands out from the page by 3:1 like the outline of a bar (WCAG 2.2, 1.4.11). It has no
 * name, so the legend leaves it out, and all of them lie under every line. It takes the line's dash.
 */
function casings(ctx: Context, chart: LineChart): LineSeriesOption[] {
  const { theme } = ctx;
  return chart.series.flatMap((series, i) =>
    outline(theme, seriesColour(theme, i)).borderWidth === 0
      ? []
      : [
          {
            type: "line",
            data: [...series.values],
            silent: true,
            symbol: "none",
            lineStyle: {
              color: theme.lineStrong,
              width: theme.stroke.strong + 2 * theme.stroke.thin,
              type: dash(theme, i),
            },
          },
        ],
  );
}

export function lineSeries(
  ctx: Context,
  chart: LineChart,
  names: readonly string[],
  printed: Printed,
): LineSeriesOption[] {
  const { theme } = ctx;
  const labelled = chart.labels === true;
  const lines = chart.series.map((series, i): LineSeriesOption => {
    const colour = seriesColour(theme, i);
    const { symbol } = seriesMark(theme, i);
    return {
      type: "line",
      name: names[i] ?? series.name,
      data: labelled ? valuesOf(series.values, i, printed) : [...series.values],
      silent: true,
      symbol,
      symbolSize: pointSize(ctx),
      showSymbol: pointsShown(chart),
      lineStyle: {
        color: colour,
        width: theme.stroke.strong,
        type: dash(theme, i),
      },
      itemStyle: { color: colour, ...outline(theme, colour) },
      ...(chart.area ? { areaStyle: { color: colour, opacity: 0.15 } } : {}),
      label: {
        show: labelled,
        position: "top",
        distance: VALUE_DISTANCE,
        color: theme.text,
        ...clearOfTarget(ctx, chart, theme.page),
        formatter: ({ value }) => valueText(ctx, value),
      },
    };
  });
  return [...casings(ctx, chart), ...lines];
}

export function barSeries(
  ctx: Context,
  chart: BarChart,
  names: readonly string[],
  printed: Printed,
): BarSeriesOption[] {
  const { theme } = ctx;
  const labelled = chart.labels === true;
  const outside = chart.horizontal ? "right" : "top";
  return chart.series.map((series, i) => {
    const colour = seriesColour(theme, i);
    return {
      type: "bar",
      name: names[i] ?? series.name,
      data: labelled ? valuesOf(series.values, i, printed) : [...series.values],
      silent: true,
      ...(chart.stacked ? { stack: "total" } : {}),
      ...barGaps(chart.stacked ? 1 : chart.series.length),
      itemStyle: { color: colour, ...outline(theme, colour) },
      label: {
        show: labelled,
        position: chart.stacked ? "inside" : outside,
        distance: VALUE_DISTANCE,
        color: chart.stacked ? textOn(theme, colour) : theme.text,
        ...clearOfTarget(ctx, chart, chart.stacked ? colour : theme.page),
        formatter: ({ value }) => valueText(ctx, value),
      },
    };
  });
}
