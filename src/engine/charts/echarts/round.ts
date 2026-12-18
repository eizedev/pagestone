// Pie and gauge charts: shares of a whole, and one value on a scale.
import type { GaugeChart, PieChart } from "../spec.ts";
import { outline, seriesColour } from "../theme.ts";
import { base, top, valueText, type Context, type EChartsOption } from "./options.ts";

/** The pie's place: centred below the title, its labels outside the slices. */
function pieLayout(ctx: Context, chart: PieChart) {
  const above = top(ctx, chart.title);
  const centre = above + (ctx.height - above) / 2;
  const outer = Math.max(0, Math.min(ctx.width, ctx.height - above) / 2 - ctx.theme.size.label * 3);
  return { center: [ctx.width / 2, centre], radius: chart.donut ? [outer * 0.6, outer] : outer };
}

/** The option of a pie: each slice labelled with its label and value, so it needs no legend. */
export function pieOption(ctx: Context, chart: PieChart): EChartsOption {
  const { theme } = ctx;
  return {
    ...base(ctx, chart.title),
    series: [
      {
        type: "pie",
        silent: true,
        ...pieLayout(ctx, chart),
        data: chart.slices.map((slice, i) => {
          const colour = seriesColour(theme, i);
          return {
            name: slice.label,
            value: slice.value,
            itemStyle: { color: colour, ...outline(theme, colour) },
          };
        }),
        label: {
          color: theme.text,
          width: ctx.width / 4,
          overflow: "truncate",
          formatter: ({ name, value }) => `${name}\n${valueText(ctx, value)}`,
        },
        labelLine: { lineStyle: { color: theme.lineStrong, width: theme.stroke.thin } },
      },
    ],
  };
}

/** The gauge's arc: a track in the line colour, filled with the accent, its ends labelled. */
function gaugeArc(ctx: Context, below: number) {
  const { theme } = ctx;
  const arc = theme.gap.medium * 1.5;
  return {
    progress: { show: true, width: arc, itemStyle: { color: theme.accent } },
    axisLine: { lineStyle: { width: arc, color: [[1, theme.line]] as [number, string][] } },
    axisTick: { show: false },
    splitLine: { show: false },
    pointer: { show: false },
    anchor: { show: false },
    axisLabel: {
      color: theme.muted,
      fontSize: theme.size.label,
      distance: 0,
      padding: [below, 0, 0, 0],
      formatter: (value: number) => ctx.formats.number(value),
    },
  };
}

/** The gauge's value in the middle of the arc, with its label below. */
function gaugeTexts(ctx: Context, chart: GaugeChart, radius: number) {
  const { theme } = ctx;
  return {
    title: {
      show: chart.label !== undefined,
      offsetCenter: [0, "-12%"],
      color: theme.muted,
      fontSize: theme.size.label,
      // inside the arc
      width: radius * 1.4,
      overflow: "truncate" as const,
    },
    detail: {
      offsetCenter: [0, "-40%"],
      color: theme.text,
      fontSize: theme.size.value,
      fontWeight: theme.bold,
      formatter: (value: number) => `${ctx.formats.number(value)}${beyond(ctx, chart, value)}`,
    },
  };
}

/**
 * The arrow after a gauge's value outside its scale: up above `max`, where the arc is full, and
 * down below `min`, where it is empty. Nothing within the scale, nor for a value that prints as
 * the end it lies beyond, such as 100.0004 that shows as 100.
 */
function beyond(ctx: Context, chart: GaugeChart, value: number): string {
  const { min = 0, max = 100 } = chart;
  const shown = ctx.formats.number(value);
  if (value > max && shown !== ctx.formats.number(max)) return " \u25b4";
  return value < min && shown !== ctx.formats.number(min) ? " \u25be" : "";
}

/** The option of a gauge: an arc from min to max, filled up to the value, the value in its middle. */
export function gaugeOption(ctx: Context, chart: GaugeChart): EChartsOption {
  const { theme } = ctx;
  const above = top(ctx, chart.title);
  // the scale's ends are labelled below the arc's ends, on one line
  const below = theme.size.label * 2;
  const radius = Math.max(
    0,
    Math.min(ctx.width / 2 - theme.gap.medium, ctx.height - above - below),
  );
  return {
    ...base(ctx, chart.title),
    series: [
      {
        type: "gauge",
        silent: true,
        min: chart.min ?? 0,
        max: chart.max ?? 100,
        splitNumber: 1,
        startAngle: 180,
        endAngle: 0,
        center: [ctx.width / 2, above + radius],
        radius,
        ...gaugeArc(ctx, below),
        ...gaugeTexts(ctx, chart, radius),
        data: [{ value: chart.value, name: chart.label ?? "" }],
      },
    ],
  };
}
