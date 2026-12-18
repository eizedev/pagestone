// Gauge charts: one value on a scale.
import { textWidth } from "../../fonts/metrics.ts";
import type { GaugeChart } from "../spec.ts";
import { lineHeight } from "./labels.ts";
import { base, top, type Context, type EChartsOption } from "./options.ts";

/** The gauge's arc: a track in the line colour, filled with the accent, its ends labelled. */
function gaugeArc(ctx: Context, below: number) {
  const { theme } = ctx;
  const arc = arcWidth(ctx);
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

/** The arc's width, from the design's medium gap. */
const arcWidth = (ctx: Context) => ctx.theme.gap.medium * 1.5;

/**
 * How high the gauge's texts sit above the arc's centre, where the labels of the scale's ends print
 * on the centre line: the label's middle just above them, and the bottom of the value above both.
 */
function gaugeRows(ctx: Context, chart: GaugeChart) {
  const { size, gap } = ctx.theme;
  const line = lineHeight(size.label);
  const label = line / 2 + gap.small / 2 + line / 2;
  const bottom =
    chart.label === undefined ? line / 2 + gap.small / 2 : label + line / 2 + gap.small / 2;
  return { label, bottom };
}

/**
 * The size of the gauge's value inside an arc of `radius`, and how high its middle sits above the
 * arc's centre: as large as the design's value size and as small as needed to stay clear of the
 * arc and the labels below it, never below the label size (#283). Undefined when the value does
 * not fit even at the label size.
 */
export function gaugeValue(
  ctx: Context,
  chart: GaugeChart,
  radius: number,
): { size: number; middle: number } | undefined {
  const { size } = ctx.theme;
  const inner = radius - arcWidth(ctx);
  const { bottom } = gaugeRows(ctx, chart);
  const text = ctx.formats.number(chart.value);
  for (let each = size.value; each >= size.label; each -= 0.5) {
    const high = bottom + lineHeight(each);
    const half = Math.sqrt(Math.max(0, inner * inner - high * high));
    if (textWidth(text, each, "bold") / 2 <= half) {
      return { size: each, middle: bottom + lineHeight(each) / 2 };
    }
  }
  return undefined;
}

/** The gauge's value inside the arc, sized by gaugeValue, with its label below it. */
function gaugeTexts(ctx: Context, chart: GaugeChart, radius: number) {
  const { theme } = ctx;
  const rows = gaugeRows(ctx, chart);
  const value = gaugeValue(ctx, chart, radius) ?? {
    size: theme.size.label,
    middle: rows.bottom + lineHeight(theme.size.label) / 2,
  };
  return {
    title: {
      show: chart.label !== undefined,
      offsetCenter: [0, -rows.label],
      color: theme.muted,
      fontSize: theme.size.label,
      // inside the arc
      width: radius * 1.4,
      overflow: "truncate" as const,
    },
    detail: {
      offsetCenter: [0, -value.middle],
      color: theme.text,
      fontSize: value.size,
      fontWeight: theme.bold,
      formatter: (number: number) => ctx.formats.number(number),
    },
  };
}

/** The radius of a gauge: as wide as the chart and as high as the room below its title allows. */
export function gaugeRadius(ctx: Context, chart: GaugeChart): number {
  const { theme } = ctx;
  const above = top(ctx, chart.title);
  return Math.max(
    0,
    Math.min(ctx.width / 2 - theme.gap.medium, ctx.height - above - gaugeBelow(ctx)),
  );
}

/** The room below the arc's ends for the scale's labels, on one line. */
const gaugeBelow = (ctx: Context) => ctx.theme.size.label * 2;

/** The option of a gauge: an arc from min to max, filled up to the value, the value inside it. */
export function gaugeOption(ctx: Context, chart: GaugeChart): EChartsOption {
  const above = top(ctx, chart.title);
  const below = gaugeBelow(ctx);
  const radius = gaugeRadius(ctx, chart);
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
