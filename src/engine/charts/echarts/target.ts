// The target of a line or a bar chart (#798): a thin dashed line across the plot at one value, with
// its name and its value at the line's end. It is no series: it has no markers and no entry in the
// legend, and no series has its width and dash. Its label stands beside the plot, where no line,
// bar or value can reach it: right of it, or above it where the bars run to the right.
import type { CustomSeriesOption } from "echarts/charts";
import type { BarChart, LineChart } from "../spec.ts";
import { horizontalBars } from "./axes.ts";
import { fitLabel, labelWidth, lineHeight } from "./labels.ts";
import type { Context } from "./options.ts";

type Cartesian = LineChart | BarChart;

/** The share of the chart's width up to which the label stands on one line right of the plot. */
const ONE_LINE = 1 / 8;
/** The share of the chart's width the name takes at most; what is longer ends in an ellipsis. */
const WIDEST_NAME = 1 / 4;

/** The height of a line of the label over its size: its two lines read as one text. */
const LINE_HEIGHT = 1.3;

/** Whether the chart draws its target: one without values draws no axis to place it on. */
export function hasTarget(chart: Cartesian): boolean {
  return (
    chart.target !== undefined &&
    chart.series.some(({ values }) => values.some((value) => value !== null))
  );
}

/**
 * The name and the value of the target as they print, such as `Target 99.90%`: on one line above
 * horizontal bars, or where that is short; else the name over the value. Only the name is shortened.
 */
function targetText(ctx: Context, chart: Cartesian): string {
  const { label = "", value = 0 } = chart.target ?? {};
  const size = ctx.theme.size.label;
  const name = label.replaceAll("\n", " ").trim();
  const number = ctx.formats.number(value);
  if (name === "") return number;
  const line = `${name} ${number}`;
  if (labelWidth(line, size) <= ctx.width * ONE_LINE) return line;
  const shown = fitLabel(name, ctx.width * WIDEST_NAME, size, 1);
  return `${shown}${horizontalBars(chart) ? " " : "\n"}${number}`;
}

/** The room the target's label takes right of the plot, or above it beside horizontal bars. */
export function targetRoom(ctx: Context, chart: Cartesian): { right: number; above: number } {
  if (!hasTarget(chart)) return { right: 0, above: 0 };
  const { gap, size } = ctx.theme;
  return horizontalBars(chart)
    ? { right: 0, above: lineHeight(size.label) + gap.small }
    : { right: labelWidth(targetText(ctx, chart), size.label) + gap.small, above: 0 };
}

/** Where ECharts puts the plot, which it alone knows. */
interface Plot {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The line from end to end of the plot at `at`, and where its label stands. */
function places(ctx: Context, plot: Plot, at: readonly number[], text: string, across: boolean) {
  const { gap, size } = ctx.theme;
  const [x = 0, y = 0] = at;
  if (!across) {
    const end = plot.x + plot.width;
    // level with the line, but never past the top of the chart
    const half = (text.split("\n").length * size.label * LINE_HEIGHT) / 2;
    return {
      line: { x1: plot.x, y1: y, x2: end, y2: y },
      label: {
        x: end + gap.small,
        y: Math.max(half, y),
        align: "left" as const,
        verticalAlign: "middle" as const,
      },
    };
  }
  // centred over the line, but never past an edge of the chart
  const half = labelWidth(text, size.label) / 2;
  const middle = Math.max(half, Math.min(x, ctx.width - half));
  return {
    line: { x1: x, y1: plot.y - gap.small / 2, x2: x, y2: plot.y + plot.height },
    label: {
      x: middle,
      y: plot.y - gap.small,
      align: "center" as const,
      verticalAlign: "bottom" as const,
    },
  };
}

/**
 * Where the target lies among ECharts' shapes: in the `z` of its series, a bar is at `z2` 1 and its
 * value at 3, a line at 10, its points at 100 and their values above. So the target lies over bars
 * and lines, where data right on it does not hide it, and under the points and every value.
 */
const LAYER = { bar: { z: 2, z2: 2 }, line: { z: 3, z2: 50 } } as const;

/** The target as a series of one shape, or none. It has no name, so the legend leaves it out. */
export function targetLine(ctx: Context, chart: Cartesian): CustomSeriesOption[] {
  const { target } = chart;
  if (target === undefined || !hasTarget(chart)) return [];
  const { theme } = ctx;
  const across = horizontalBars(chart);
  const text = targetText(ctx, chart);
  // half as wide as a line of data, in dashes no line of data has (series.ts)
  const width = theme.stroke.strong / 2;
  const { z, z2 } = LAYER[chart.type];
  return [
    {
      type: "custom",
      silent: true,
      clip: false,
      z,
      data: [across ? [target.value, 0] : [0, target.value]],
      renderItem: (params, api) => {
        const plot = params.coordSys as unknown as Plot;
        const at = api.coord([api.value(0), api.value(1)]);
        const { line, label } = places(ctx, plot, at, text, across);
        const dashes = { stroke: theme.text, lineWidth: width, lineDash: [5 * width, 3 * width] };
        // on a dark bar the line needs a light ground; on a line it would cut the data
        const ground = { stroke: theme.page, lineWidth: 2 * width };
        const font = {
          fontFamily: theme.fontFamily,
          fontSize: theme.size.label,
          lineHeight: theme.size.label * LINE_HEIGHT,
        };
        return {
          type: "group",
          children: [
            ...(chart.type === "bar"
              ? [{ type: "line" as const, shape: line, style: ground, z2 }]
              : []),
            { type: "line" as const, shape: line, style: dashes, z2 },
            { type: "text" as const, style: { ...label, ...font, text, fill: theme.text }, z2 },
          ],
        };
      },
    },
  ];
}

/**
 * The edge that keeps a value readable where the target runs through it, in the colour it stands on.
 * Without a target a value has none.
 */
export function clearOfTarget(ctx: Context, chart: Cartesian, ground: string) {
  return hasTarget(chart)
    ? { textBorderColor: ground, textBorderWidth: 2 * ctx.theme.stroke.strong }
    : {};
}
