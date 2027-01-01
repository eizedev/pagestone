// What the caller sets on the axes of a line or a bar chart (#290, #291): the span of the value
// axis, a title per axis, and the mark at the foot of a value axis that does not start at 0.
import type { CustomSeriesOption } from "echarts/charts";
import type { BarChart, LineChart } from "../spec.ts";
import { fitLabel, lineHeight } from "./labels.ts";
import { LABEL_MARGIN, type Context, type Extent } from "./options.ts";

type Cartesian = LineChart | BarChart;

/** The ends of the value axis the caller set, where they hold every value. */
export type Ends = { min?: number; max?: number };

/** Whether the value axis runs across the chart, as beside horizontal bars. */
export const horizontalBars = (chart: Cartesian) =>
  chart.type === "bar" && chart.horizontal === true;

/**
 * The span of the value axis: `auto`, the span Pagestone chose for the values, with each end the
 * caller set in its place. A value beyond that end extends the axis to it; it is never cut off.
 */
export function spanOf(chart: Cartesian, values: Extent, auto: Extent): Extent {
  const { min, max } = chart.valueAxis ?? {};
  // a chart without values draws no axis to set
  if (!(values.min <= values.max)) return auto;
  return {
    min: min === undefined ? auto.min : Math.min(min, values.min),
    max: max === undefined ? auto.max : Math.max(max, values.max),
  };
}

/**
 * The ends ECharts' axis takes as they are: those the caller set that hold every value. An end a
 * value passes, or one not set, ECharts rounds out to its steps.
 */
export function fixedEnds(chart: Cartesian, values: Extent): Ends {
  const { min, max } = chart.valueAxis ?? {};
  if (!(values.min <= values.max)) return {};
  return {
    ...(min !== undefined && min <= values.min ? { min } : {}),
    ...(max !== undefined && max >= values.max ? { max } : {}),
  };
}

/**
 * The labels of an axis from `start` to `end` with ends the caller set: ECharts' steps, less those
 * within half a step of a set end, and the set ends. ECharts would hide the label of an end that
 * touches a step's, often the end's own.
 */
export function endLabels(ends: Ends, start: number, end: number, step: number): number[] {
  const near = (value: number, to: number | undefined) =>
    to !== undefined && Math.abs(value - to) < step / 2;
  // rounded to the step's decimals, as ECharts rounds its ends: 6 * 0.2 is just above 1.2, and
  // ECharts drops a label outside its axis
  const decimals = Math.max(0, -Math.floor(Math.log10(step)));
  const steps: number[] = [];
  const first = Math.ceil(start / step - 1e-9);
  // counted from 0, not from `first`: past the integers a number holds exactly, adding 1 changes nothing
  const count = Math.floor(end / step + 1e-9) - first;
  for (let k = 0; k <= count; k += 1) {
    const at = Number(((first + k) * step).toFixed(decimals));
    if (!near(at, ends.min) && !near(at, ends.max)) steps.push(at);
  }
  // two steps finer than a number holds can be the same number
  return [
    ...(ends.min === undefined ? [] : [ends.min]),
    ...new Set(steps),
    ...(ends.max === undefined ? [] : [ends.max]),
  ];
}

/** The most fraction digits endDigits counts: a set end is a round number, rarely finer. */
const MOST_END_DIGITS = 6;

/** The fraction digits `value` needs to print as itself, up to MOST_END_DIGITS. */
function digitsOf(value: number | undefined): number {
  if (value === undefined) return 0;
  let digits = 0;
  while (digits < MOST_END_DIGITS && !Number.isInteger(Number((value * 10 ** digits).toFixed(6))))
    digits += 1;
  return digits;
}

/**
 * The fraction digits the ends the caller set need, so that an end off ECharts' steps, such as 1.5
 * below a label 2, prints as itself and not rounded onto its neighbour.
 */
export const endDigits = ({ min, max }: Ends): number => Math.max(digitsOf(min), digitsOf(max));

/** Whether a title prints anything: an empty one, or one of spaces, is none and takes no room. */
const shown = (title: string | undefined) => title !== undefined && title.trim() !== "";

/** The room of an axis title: its line and the gap that sets it apart. */
const titleLine = (ctx: Context) => lineHeight(ctx.theme.size.label) + ctx.theme.gap.small;

/**
 * The room the axis titles take above and below the plot: the title of the axis that runs up the
 * chart stands above it, the title of the axis that runs across stands below its labels.
 */
export function titleRoom(ctx: Context, chart: Cartesian): { above: number; below: number } {
  const across = horizontalBars(chart) ? chart.valueAxis : chart.categoryAxis;
  const up = horizontalBars(chart) ? chart.categoryAxis : chart.valueAxis;
  return {
    above: shown(up?.title) ? titleLine(ctx) : 0,
    below: shown(across?.title) ? titleLine(ctx) : 0,
  };
}

/**
 * The name options of an axis with `title`: across the chart centred below its labels, up the
 * chart level above its top end, starting at the axis, so it reads without turning the page. The
 * title takes one line of the plot's `width`, shortened with an ellipsis where it is longer.
 * `inverse` is an axis that runs from the top, whose top end is its start; `apart` is what stands
 * between a title above the plot and the plot, such as the target's label.
 */
export function axisTitle(
  ctx: Context,
  text: string | undefined,
  {
    up,
    width,
    inverse = false,
    apart = 0,
  }: { up: boolean; width: number; inverse?: boolean; apart?: number },
) {
  if (text === undefined || !shown(text)) return {};
  const { theme } = ctx;
  const title = fitLabel(text, width, theme.size.label, 1);
  const style = { color: theme.muted, fontSize: theme.size.label };
  return up
    ? {
        name: title,
        nameLocation: inverse ? ("start" as const) : ("end" as const),
        nameGap: theme.gap.small + apart,
        nameTextStyle: { ...style, align: "left" as const, verticalAlign: "bottom" as const },
      }
    : {
        name: title,
        nameLocation: "middle" as const,
        nameGap: lineHeight(theme.size.label) + LABEL_MARGIN + theme.gap.small,
        nameTextStyle: { ...style, verticalAlign: "top" as const },
      };
}

/**
 * The break mark at the label size `size`: two zigzags of four strokes, each stroke half a label
 * wide and half as tall, one above the other a third of a label apart, so the mark reads as a
 * cut through the base line at print size.
 */
function breakMark(x: number, foot: number, size: number): number[][][] {
  const stroke = size / 2;
  const apart = size / 3;
  return [foot - apart / 2, foot + apart / 2].map((middle) =>
    [0, 1, 2, 3, 4].map((k) => [x + k * stroke, middle + (k % 2 === 0 ? 1 : -1) * (stroke / 2)]),
  );
}

/**
 * A break mark at the foot of a value axis that does not start at 0, two zigzags across the start
 * of the lowest grid line in place of the base line, so a reader does not take the lowest grid line for zero
 * (#290). It is drawn where the plot is, which ECharts alone knows, so it is a series that draws
 * one shape and holds no value of its own: `at` is a value the axis spans anyway.
 */
export function brokenFoot(ctx: Context, at: number): CustomSeriesOption {
  const { theme } = ctx;
  const style = { fill: "none", stroke: theme.lineStrong, lineWidth: theme.stroke.thin };
  return {
    type: "custom",
    silent: true,
    clip: false,
    z: 3,
    data: [[0, at]],
    renderItem: (params) => {
      const plot = params.coordSys as unknown as { x: number; y: number; height: number };
      const foot = plot.y + plot.height;
      return {
        type: "group",
        children: breakMark(plot.x, foot, theme.size.label).map((points) => ({
          type: "polyline" as const,
          shape: { points },
          style,
        })),
      };
    },
  };
}
