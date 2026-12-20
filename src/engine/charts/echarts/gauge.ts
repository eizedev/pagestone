// Gauge charts: one value on a scale. The arc spans two thirds of a circle, open at the bottom;
// the value and its label sit in that opening, between the arc's ends, never on the arc. The
// arc's width is a share of its radius, so the gauge keeps its proportions at every width (#283).
import { warning } from "../../warnings.ts";
import { textWidth } from "../../fonts/metrics.ts";
import type { GaugeChart } from "../spec.ts";
import { lineHeight } from "./labels.ts";
import { base, top, type Context, type EChartsOption } from "./options.ts";

/** The arc's ends, in degrees from the right, counter-clockwise: 30 degrees below each side. */
const START = 210;
const END = -30;

/** How far the arc's ends reach below its centre, as a share of its radius: sin 30 degrees. */
const ENDS_BELOW = 0.5;

/** The arc's width as a share of its radius. */
const ARC = 0.12;

/** The gauge's arc: a track in the line colour, filled with the accent, its ends labelled inside. */
function gaugeArc(ctx: Context, radius: number) {
  const { theme } = ctx;
  const arc = radius * ARC;
  return {
    progress: { show: true, width: arc, itemStyle: { color: theme.accent } },
    axisLine: { lineStyle: { width: arc, color: [[1, theme.line]] as [number, string][] } },
    axisTick: { show: false },
    // ECharts measures the labels' distance from the arc's outer edge, past the split lines even
    // when they are hidden: without them, the labels keep a gap from the arc's inner edge (#571)
    splitLine: { show: false, length: 0, distance: 0 },
    pointer: { show: false },
    anchor: { show: false },
    axisLabel: {
      color: theme.muted,
      fontSize: theme.size.label,
      distance: arc + theme.gap.small,
      formatter: (value: number) => ctx.formats.number(value),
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
  if (value > max && shown !== ctx.formats.number(max)) return ABOVE;
  return value < min && shown !== ctx.formats.number(min) ? BELOW : "";
}

/** The arrows after a gauge's value outside its scale. */
const ABOVE = " \u25b4";
const BELOW = " \u25be";

/**
 * Warns about a gauge whose value lies outside its scale, where beyond() prints an arrow: the arc
 * shows it full or empty. At the block itself; the message holds neither the value nor the scale.
 */
function warnBeyond(ctx: Context, chart: GaugeChart): void {
  const arrow = beyond(ctx, chart, chart.value);
  if (arrow === ABOVE) {
    ctx.warn(
      warning(
        "gauge-above-max",
        "The value is above the scale's max, so the arc shows it full.",
        "",
      ),
    );
  } else if (arrow === BELOW) {
    ctx.warn(
      warning(
        "gauge-below-min",
        "The value is below the scale's min, so the arc shows it empty.",
        "",
      ),
    );
  }
}

/** The value as the gauge prints it, with its arrow outside the scale. */
const valueText = (ctx: Context, chart: GaugeChart) =>
  `${ctx.formats.number(chart.value)}${beyond(ctx, chart, chart.value)}`;

/** The next smaller size to try, down to `least`, then below it to end the search. */
const stepDown = (size: number, least: number) =>
  size === least ? -Infinity : Math.max(least, size - 0.5);

/** The value's size against the arc's radius, at most: the gauge keeps its proportions. */
const VALUE_SHARE = 0.35;

/**
 * The gauge's radius and the size of its value. The value sits below the labels of the scale's
 * ends, between the arc's ends, with the gauge's label below it; the arc takes the height that
 * leaves. The value is as large as the design's value size, as large as a share of the radius and
 * as small as it must be to fit between the arc's ends, never below the label size (#283).
 * Undefined where it does not fit even at the label size: a columns block then stacks the gauge.
 */
export function gaugeLayout(
  ctx: Context,
  chart: GaugeChart,
): { radius: number; size: number } | undefined {
  const { size, gap } = ctx.theme;
  const text = valueText(ctx, chart);
  const room = ctx.height - top(ctx, chart.title);
  const scale = [chart.min ?? 0, chart.max ?? 100]
    .map((end) => textWidth(ctx.formats.number(end), size.label, "regular"))
    .reduce((sum, each) => sum + each, 0);
  // half a pixel smaller each time, down to the label size itself
  for (let each = size.value; each >= size.label; each = stepDown(each, size.label)) {
    const radius = Math.min(
      ctx.width / 2 - gap.medium,
      (room - belowEnds(ctx, chart, each)) / (1 + ENDS_BELOW),
    );
    const between = radius * (1 - ARC) * Math.cos(Math.PI / 6) - gap.small;
    // the labels of the scale's ends print inside the arc's ends, towards each other
    const ends = 2 * between >= scale + gap.medium;
    if (ends && each <= radius * VALUE_SHARE && textWidth(text, each, "bold") / 2 <= between) {
      return { radius, size: each };
    }
  }
  return undefined;
}

/** The room below the line of the arc's ends: the labels of the scale's ends, the value, the label. */
function belowEnds(ctx: Context, chart: GaugeChart, value: number): number {
  const { size, gap } = ctx.theme;
  const label = lineHeight(size.label);
  const own = chart.label === undefined ? 0 : label + gap.small;
  return label / 2 + gap.small + lineHeight(value) + own + gap.small;
}

/** The gauge's value below the labels of the scale's ends, and its label below the value. */
function gaugeTexts(ctx: Context, chart: GaugeChart, { radius, size }: GaugeLayout) {
  const { theme } = ctx;
  const label = lineHeight(theme.size.label);
  const valueTop = radius * ENDS_BELOW + label / 2 + theme.gap.small;
  return {
    title: {
      show: chart.label !== undefined,
      offsetCenter: [0, valueTop + lineHeight(size) + theme.gap.small + label / 2],
      color: theme.muted,
      fontSize: theme.size.label,
      width: radius * 2,
      overflow: "truncate" as const,
    },
    detail: {
      offsetCenter: [0, valueTop + lineHeight(size) / 2],
      color: theme.text,
      fontSize: size,
      fontWeight: theme.bold,
      formatter: () => valueText(ctx, chart),
    },
  };
}

type GaugeLayout = { radius: number; size: number };

/** The option of a gauge: an arc from min to max, filled up to the value, the value below it. */
export function gaugeOption(ctx: Context, chart: GaugeChart): EChartsOption {
  warnBeyond(ctx, chart);
  // where nothing fits, the value at the label size and the arc in the room that leaves
  const layout = gaugeLayout(ctx, chart) ?? {
    size: ctx.theme.size.label,
    radius: Math.max(
      0,
      (ctx.height - top(ctx, chart.title) - belowEnds(ctx, chart, ctx.theme.size.label)) /
        (1 + ENDS_BELOW),
    ),
  };
  const { radius } = layout;
  return {
    ...base(ctx, chart.title),
    series: [
      {
        type: "gauge",
        silent: true,
        min: chart.min ?? 0,
        max: chart.max ?? 100,
        splitNumber: 1,
        startAngle: START,
        endAngle: END,
        center: [ctx.width / 2, top(ctx, chart.title) + radius],
        radius,
        ...gaugeArc(ctx, radius),
        ...gaugeTexts(ctx, chart, layout),
        data: [{ value: chart.value, name: chart.label ?? "" }],
      },
    ],
  };
}
