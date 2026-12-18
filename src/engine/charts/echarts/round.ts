// Pie and gauge charts: shares of a whole, and one value on a scale.
import type { NumberFormatSpec } from "../../locale/format.ts";
import { warning, type Warn } from "../../warnings.ts";
import type { GaugeChart, PieChart } from "../spec.ts";
import { outline, seriesColour } from "../theme.ts";
import { lineHeight } from "./labels.ts";
import { base, top, valueText, type Context, type EChartsOption } from "./options.ts";

/** The pie's place: centred below the title, its labels outside the slices. */
function pieLayout(ctx: Context, chart: PieChart) {
  const above = top(ctx, chart.title);
  const centre = above + (ctx.height - above) / 2;
  const outer = Math.max(0, Math.min(ctx.width, ctx.height - above) / 2 - ctx.theme.size.label * 3);
  return { center: [ctx.width / 2, centre], radius: chart.donut ? [outer * 0.6, outer] : outer };
}

/**
 * The most slices a pie labels beside their slices. Measured at a chart block's 480 by 270 points,
 * with labels of two 10 px lines: equal slices first push their labels together at the least
 * distance ECharts keeps at 13 slices, slices of falling size (1/k) at 7, and those overlap from 20.
 * @internal exported for the test that checks the catalogue's entry names the same number
 */
export const PIE_SLICES_LABELLED = 12;

/** How far, in percentage points, the slices of a pie in percent may add up from 100. */
const PERCENT_SLACK = 1;

/**
 * A warning for a pie in the percent format whose slices do not add up to 100: each label shows a
 * percentage its slice does not have, such as 10 % for seven tenths of the pie.
 */
export function checkPercentPie(
  chart: PieChart,
  format: NumberFormatSpec | undefined,
  warn: Warn,
): void {
  if (format?.style !== "percent") return;
  const whole = chart.slices.reduce((sum, slice) => sum + slice.value, 0);
  if (Math.abs(whole - 100) > PERCENT_SLACK) {
    const message =
      "The slices do not add up to 100, so each label shows a percentage its slice does not have.";
    // the chart's number format, which a chart block names in its field `number`
    warn(warning("pie-percent-sum", message, "/number"));
  }
}

/**
 * Warns about slices of 0, which have no area and print no label: all of them leave the pie
 * empty, some of them leave their categories out of the labels.
 */
function warnZeroSlices(ctx: Context, chart: PieChart): void {
  const zero = chart.slices.filter((slice) => slice.value === 0).length;
  if (zero === chart.slices.length) {
    ctx.warn(warning("pie-all-zero", "Every slice is 0, so the pie draws no slice.", "/slices"));
  } else if (zero > 0) {
    const message = `${String(zero)} of ${String(chart.slices.length)} slices are 0: they have no area and print no label.`;
    ctx.warn(warning("pie-slice-unlabelled", message, "/slices"));
  }
}

/** The smallest share one fraction digit shows, in percent. */
const LEAST_SHARE = 0.1;

/**
 * A share in percent as it prints: a slice with a value never reads 0.0 % or, beside others,
 * 100.0 %, but less than the least share or more than all but it.
 */
function shareText(ctx: Context, percent: number): string {
  if (percent > 0 && percent < LEAST_SHARE / 2) return `<${ctx.formats.share(LEAST_SHARE)}`;
  if (percent < 100 && percent >= 100 - LEAST_SHARE / 2) {
    return `>${ctx.formats.share(100 - LEAST_SHARE)}`;
  }
  return ctx.formats.share(percent);
}

/**
 * Whether a share has room on a line of its own: ECharts hides a label that would overlap another,
 * and a pie has no legend, so a crowded pie keeps two lines a label, the share after the value.
 */
function shareLine(ctx: Context, chart: PieChart): boolean {
  const labelled = chart.slices.filter((slice) => slice.value > 0).length;
  // small slices side by side put their labels in one column, so each label counts in full
  const tall = labelled * 3 * lineHeight(ctx.theme.size.label);
  return tall <= ctx.height - top(ctx, chart.title);
}

/** A slice's label: its label and value, and with `share` its share of `whole`. */
function sliceText(ctx: Context, chart: PieChart, whole: number) {
  const apart = shareLine(ctx, chart) ? "\n" : " ";
  return ({ name, value }: { name: string; value: unknown }): string => {
    const shown = `${name}\n${valueText(ctx, value)}`;
    if (chart.share !== true || typeof value !== "number") return shown;
    const share = shareText(ctx, (value / whole) * 100);
    return apart === "\n" ? `${shown}\n${share}` : `${shown} (${share})`;
  };
}

/**
 * The option of a pie: each slice labelled with its label and value, so it needs no legend. A slice
 * of 0 has no area, so it gets no label and no line pointing at nothing, and a warning.
 */
export function pieOption(ctx: Context, chart: PieChart): EChartsOption {
  const { theme } = ctx;
  warnZeroSlices(ctx, chart);
  if (chart.slices.length > PIE_SLICES_LABELLED) {
    const message = `The pie has more than ${String(PIE_SLICES_LABELLED)} slices, so their labels crowd and move away from their slices.`;
    // at the block's data set, whose rows are the slices
    ctx.warn(warning("pie-many-slices", message, "/data"));
  }
  const whole = chart.slices.reduce((sum, slice) => sum + slice.value, 0);
  const hidden = { label: { show: false }, labelLine: { show: false } };
  return {
    ...base(ctx, chart.title),
    series: [
      {
        type: "pie",
        silent: true,
        ...pieLayout(ctx, chart),
        // slices that add up to 0 draw nothing: not equal slices, lines where slices would be or
        // the circle ECharts draws for a pie of no slices
        showEmptyCircle: false,
        data: (whole === 0 ? [] : chart.slices).map((slice, i) => {
          const colour = seriesColour(theme, i);
          return {
            name: slice.label,
            value: slice.value,
            itemStyle: { color: colour, ...outline(theme, colour) },
            ...(slice.value === 0 ? hidden : {}),
          };
        }),
        label: {
          color: theme.text,
          width: ctx.width / 4,
          overflow: "truncate",
          formatter: sliceText(ctx, chart, whole),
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

/** The option of a gauge: an arc from min to max, filled up to the value, the value in its middle. */
export function gaugeOption(ctx: Context, chart: GaugeChart): EChartsOption {
  warnBeyond(ctx, chart);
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
