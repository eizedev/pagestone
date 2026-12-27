// Pie charts: shares of a whole, their names in a legend below. Where it is wide enough, each slice
// is labelled outside, with a line, with its name, its value and its share. In a narrow column the
// slices carry only their share, or their value without `share`, and a slice too small for it
// gets it in the legend. Where neither fits uncut, the pie does not fit its size (fit.ts), and a
// columns block stacks it (#283). Print has no hover: every slice shows its figures somewhere.
import { textWidth } from "../../fonts/metrics.ts";
import type { NumberFormatSpec } from "../../locale/format.ts";
import { warning, type Warn } from "../../warnings.ts";
import type { PieChart } from "../spec.ts";
import { outline, seriesColour, textOn } from "../theme.ts";
import { lineHeight } from "./labels.ts";
import {
  base,
  legend,
  legendRoom,
  legendRows,
  top,
  valueText,
  type Context,
  type EChartsOption,
} from "./options.ts";

/** How far, in percentage points, the slices of a pie in percent may add up from 100. */
const PERCENT_SLACK = 1;

/**
 * The most slices a pie labels beside their slices. Measured at a chart block's 480 by 270 points,
 * with labels of two 10 px lines: equal slices first push their labels together at the least
 * distance ECharts keeps at 13 slices, slices of falling size (1/k) at 7, and those overlap from 20.
 * @internal exported for the test that checks the catalogue's entry names the same number
 */
export const PIE_SLICES_LABELLED = 12;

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
  const whole = wholeOf(chart);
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

/** Warns about a pie of more slices than it labels well, and about its slices of 0. */
function warnSlices(ctx: Context, chart: PieChart): void {
  warnZeroSlices(ctx, chart);
  if (chart.slices.length > PIE_SLICES_LABELLED) {
    const message = `The pie has more than ${String(PIE_SLICES_LABELLED)} slices, so their labels crowd and move away from their slices.`;
    // at the block's data set, whose rows are the slices
    ctx.warn(warning("pie-many-slices", message, "/data"));
  }
}

const wholeOf = (chart: PieChart) => chart.slices.reduce((sum, slice) => sum + slice.value, 0);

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

/** A slice's value, and with `share` its share of the whole after it, on one line: `96 (19.2%)`. */
function figures(ctx: Context, chart: PieChart, value: number): string {
  const shown = valueText(ctx, value);
  return chart.share === true ? `${shown} (${shareOf(ctx, chart, value)})` : shown;
}

/** A slice's share of the whole; that of a slice of 0 is 0, also where every slice is (#760). */
const shareOf = (ctx: Context, chart: PieChart, value: number) =>
  shareText(ctx, value === 0 ? 0 : (value / wholeOf(chart)) * 100);

/** What a slice carries on it in a narrow column: its share, or its value without `share`. */
const onSliceText = (ctx: Context, chart: PieChart, value: number) =>
  chart.share === true ? shareOf(ctx, chart, value) : valueText(ctx, value);

const width = (ctx: Context, text: string) => textWidth(text, ctx.theme.size.label, "regular");

/**
 * Whether a share has room on a line of its own outside: ECharts hides a label that would overlap
 * another, so a crowded pie keeps two lines a label, the share after the value.
 */
function shareLine(ctx: Context, chart: PieChart): boolean {
  const labelled = chart.slices.filter((slice) => slice.value > 0).length;
  // small slices side by side put their labels in one column, so each label counts in full
  const tall = labelled * 3 * lineHeight(ctx.theme.size.label);
  return tall <= ctx.height - top(ctx, chart.title);
}

/** The lines of a slice's label outside: its name, its value, and with `share` its share. */
function outsideLines(ctx: Context, chart: PieChart, name: string, value: number): string[] {
  if (chart.share !== true) return [name, valueText(ctx, value)];
  if (!shareLine(ctx, chart)) return [name, figures(ctx, chart, value)];
  return [name, valueText(ctx, value), shareOf(ctx, chart, value)];
}

/** Half the chart's height below its title: a pie less wide across is too small to read. */
const halfRoom = (ctx: Context, chart: PieChart) => (ctx.height - top(ctx, chart.title)) / 2;

/** How a pie labels its slices: outside with lines, or with its figures on the slices. */
type Labels = "outside" | "on";

/** The pie's place above a legend of `rows` lines: its centre, its radius and its hole. */
function ringOf(ctx: Context, chart: PieChart, rows: number, labels: Labels) {
  const { theme } = ctx;
  const above = top(ctx, chart.title);
  const room = ctx.height - above - legendRoom(ctx, rows);
  const line = lineHeight(theme.size.label);
  // labels outside need, on each side, a line in two pieces and the label, a quarter wide, and
  // above and below the pie the three lines of a label
  const outer = Math.max(
    0,
    labels === "outside"
      ? Math.min(ctx.width / 4 - 2 * theme.gap.medium, room / 2 - 3 * line)
      : Math.min(ctx.width, room) / 2 - theme.gap.small,
  );
  return { centre: above + room / 2, outer, inner: chart.donut === true ? outer * 0.6 : 0 };
}

type Ring = ReturnType<typeof ringOf>;

/**
 * Whether a slice's figure fits on it: at the middle of its ring, within the chord the slice spans
 * there and the ring's depth. ECharts places a label inside at that middle.
 */
function fitsOn(ctx: Context, text: string, angle: number, { outer, inner }: Ring): boolean {
  const middle = (outer + inner) / 2;
  const chord = 2 * middle * Math.sin(Math.min(angle, Math.PI) / 2);
  return lineHeight(ctx.theme.size.label) <= outer - inner && width(ctx, text) <= chord;
}

/** Each slice's legend entry, and whether its figures print on the pie rather than in the legend. */
function entriesOf(ctx: Context, chart: PieChart, ring: Ring, labels: Labels) {
  const whole = wholeOf(chart);
  return chart.slices.map(({ label, value }) => {
    const shown =
      value > 0 &&
      (labels === "outside" ||
        fitsOn(ctx, onSliceText(ctx, chart, value), (value / whole) * 2 * Math.PI, ring));
    // a slice of 0 prints its value in the legend, without a share of nothing
    const own = value === 0 ? valueText(ctx, value) : figures(ctx, chart, value);
    return { shown, text: shown ? label : `${label} ${own}` };
  });
}

/** Whether every label outside, its name and its figures, fits a quarter of the chart's width. */
const outsideUncut = (ctx: Context, chart: PieChart) =>
  chart.slices.every(({ label, value }) =>
    outsideLines(ctx, chart, label, value).every((line) => width(ctx, line) <= ctx.width / 4),
  );

/**
 * The pie with `labels`, where every text fits uncut and the pie keeps at least halfRoom across;
 * undefined where it does not. The legend's lines change the pie's size, and the pie's size which
 * figures fit on their slice, so both are fitted until they agree.
 */
function layoutOf(ctx: Context, chart: PieChart, labels: Labels) {
  if (labels === "outside" && !outsideUncut(ctx, chart)) return undefined;
  // an entry may take a whole line of the legend, beside its swatch
  const widest = ctx.width - ctx.theme.size.label - ctx.theme.gap.small;
  let rows = 1;
  for (let round = 0; round < 3; round += 1) {
    const ring = ringOf(ctx, chart, rows, labels);
    const entries = entriesOf(ctx, chart, ring, labels);
    const texts = entries.map(({ text }) => text);
    const needed = legendRows(ctx, texts, widest);
    if (needed === rows) {
      const uncut = texts.every((text) => width(ctx, text) <= widest);
      return uncut && ring.outer * 2 >= halfRoom(ctx, chart)
        ? { labels, ring, entries }
        : undefined;
    }
    rows = needed;
  }
  return undefined;
}

type Layout = NonNullable<ReturnType<typeof layoutOf>>;

/** The layout a pie prints in: labels outside where they fit, else its figures on the slices. */
const layoutFor = (ctx: Context, chart: PieChart) =>
  layoutOf(ctx, chart, "outside") ?? layoutOf(ctx, chart, "on");

/** Whether the pie prints every name and figure uncut at its size. */
export function pieFits(ctx: Context, chart: PieChart): boolean {
  return layoutFor(ctx, chart) !== undefined;
}

/** The series' labels of `layout`: outside with lines, or a slice's figure on it where it fits. */
function labelsOf(ctx: Context, chart: PieChart, { labels, entries }: Layout) {
  const { theme } = ctx;
  if (labels === "on") {
    return {
      label: {
        position: "inside" as const,
        formatter: ({ dataIndex, value }: { dataIndex: number; value: unknown }) =>
          entries[dataIndex]?.shown === true && typeof value === "number"
            ? onSliceText(ctx, chart, value)
            : "",
      },
      labelLine: { show: false },
    };
  }
  return {
    label: {
      color: theme.text,
      width: ctx.width / 4,
      overflow: "truncate" as const,
      formatter: ({ dataIndex, value }: { dataIndex: number; value: unknown }) =>
        outsideLines(
          ctx,
          chart,
          chart.slices[dataIndex]?.label ?? "",
          typeof value === "number" ? value : 0,
        ).join("\n"),
    },
    labelLine: {
      length: theme.gap.medium,
      length2: theme.gap.medium,
      lineStyle: { color: theme.lineStrong, width: theme.stroke.thin },
    },
  };
}

/**
 * The option of a pie in the layout that fits, or with its labels outside, cut to their room, at
 * a size where none fits. A slice of 0 has no area, so it gets no label and no line pointing at
 * nothing, and a warning; its legend entry reads 0.
 */
export function pieOption(ctx: Context, chart: PieChart): EChartsOption {
  const { theme } = ctx;
  warnSlices(ctx, chart);
  const layout = layoutFor(ctx, chart) ?? {
    labels: "outside" as const,
    ring: ringOf(ctx, chart, 1, "outside"),
    entries: entriesOf(ctx, chart, ringOf(ctx, chart, 1, "outside"), "outside"),
  };
  const { ring, labels } = layout;
  const hidden = { label: { show: false }, labelLine: { show: false } };
  const texts = layout.entries.map(({ text }) => text);
  // a pie of no whole draws nothing, not even an empty legend
  const empty = wholeOf(chart) === 0;
  return {
    ...base(ctx, chart.title),
    legend: {
      show: !empty,
      ...legend(ctx),
      formatter: (name: string) => texts[Number(name)] ?? "",
      // an entry is cut only at a size where the pie does not fit (fit.ts)
      textStyle: {
        ...legend(ctx).textStyle,
        width: ctx.width - theme.size.label - theme.gap.small,
        overflow: "truncate",
      },
    },
    series: [
      {
        type: "pie",
        silent: true,
        center: [ctx.width / 2, ring.centre],
        radius: chart.donut === true ? [ring.inner, ring.outer] : ring.outer,
        ...labelsOf(ctx, chart, layout),
        // slices that add up to 0 draw nothing: not equal slices, lines where slices would be or
        // the circle ECharts draws for a pie of no slices
        showEmptyCircle: false,
        data: (empty ? [] : chart.slices).map((slice, i) => {
          const colour = seriesColour(theme, i);
          return {
            // ECharts keys a legend entry by its name, so slices of the same label would share
            // one: each slice is named by its place, and the formatters print its label (#569)
            name: String(i),
            value: slice.value,
            itemStyle: { color: colour, ...outline(theme, colour) },
            ...(labels === "on" ? { label: { color: textOn(theme, colour) } } : {}),
            ...(slice.value === 0 ? hidden : {}),
          };
        }),
      },
    ],
  };
}
