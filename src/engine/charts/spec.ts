// What a chart shows: plain data, no ECharts options. A caller names a chart type and gives labels
// and numbers; Pagestone decides how it looks, from the design tokens. Nothing here is passed to
// ECharts as it is: checkChart() checks it, and the ECharts renderer builds its own options from
// it, so no option, formatter or template string of a caller ever reaches ECharts. The report
// schema's chart block (#14) takes its fields from these types.
import type { WallTime } from "../data/table.ts";

/** A label on a category axis: text as it is, or a date the date format shows. */
export type Category = string | WallTime;

/** A named row of values, one per category. `null` is a gap: no bar, a break in the line. */
export interface Series {
  readonly name: string;
  readonly values: readonly (number | null)[];
}

interface Titled {
  /** A title above the chart. A template usually prints the block's heading instead. */
  readonly title?: string;
}

/**
 * The value axis as the caller sets it (#290, #291): a title above or below it, and where it
 * starts and ends. A value outside `min` and `max` extends the axis; it is never cut off.
 */
export interface ValueAxis {
  readonly title?: string;
  readonly min?: number;
  readonly max?: number;
}

/** The category axis as the caller sets it: a title beside it. */
export interface CategoryAxis {
  readonly title?: string;
}

/** What the values are measured against, such as an agreed availability: one value and its name. */
export interface Target {
  readonly value: number;
  readonly label: string;
}

/** The parts a line and a bar chart share: categories, their series, a target and both axes. */
interface Cartesian extends Titled {
  readonly categories: readonly Category[];
  readonly series: readonly Series[];
  /** A line across the plot; the value axis always reaches it. */
  readonly target?: Target;
  readonly valueAxis?: ValueAxis;
  readonly categoryAxis?: CategoryAxis;
}

/** Values over categories, as lines. */
export interface LineChart extends Cartesian {
  readonly type: "line";
  /** Fill the area under each line. */
  readonly area?: boolean;
  /** Print each value at its point. */
  readonly labels?: boolean;
}

/** Values over categories, as bars. */
export interface BarChart extends Cartesian {
  readonly type: "bar";
  /** Stack the series on each other instead of side by side. */
  readonly stacked?: boolean;
  /** Bars from left to right, with the categories down the side. */
  readonly horizontal?: boolean;
  /** Print each value on its bar. */
  readonly labels?: boolean;
}

/** One slice of a pie. */
export interface Slice {
  readonly label: string;
  readonly value: number;
}

/**
 * Shares of a whole. A slice with a negative value is refused: it has no size. So is a pie whose
 * slices are all 0: it has no whole.
 */
export interface PieChart extends Titled {
  readonly type: "pie";
  readonly slices: readonly Slice[];
  /** A ring with a hole in the middle. */
  readonly donut?: boolean;
  /** Each slice's share of the whole after its value. */
  readonly share?: boolean;
}

/** One value on a scale, such as an availability against 100 %. */
export interface GaugeChart extends Titled {
  readonly type: "gauge";
  readonly value: number;
  /** The start of the scale; default 0. */
  readonly min?: number;
  /** The end of the scale; default 100. */
  readonly max?: number;
  /** A word under the value, such as "Availability". */
  readonly label?: string;
}

/** Values in a grid of two category axes, as steps of shades from the subtle surface. */
export interface HeatmapChart extends Titled {
  readonly type: "heatmap";
  /** The columns, left to right. */
  readonly x: readonly Category[];
  /** The rows, top to bottom. */
  readonly y: readonly Category[];
  /** One row of values per `y`, each with one value per `x`; `null` leaves a cell empty. */
  readonly values: readonly (readonly (number | null)[])[];
  /** Print each value in its cell. */
  readonly labels?: boolean;
}

/** A chart, by its type. */
export type ChartSpec = LineChart | BarChart | PieChart | GaugeChart | HeatmapChart;

/**
 * The values a chart draws, each at least one shape: series times categories, a heatmap's cells,
 * a pie's slices, a gauge's one value. ECharts' layout and the SVG check both take time that grows
 * with them.
 */
export function chartValues(chart: ChartSpec): number {
  switch (chart.type) {
    case "line":
    case "bar":
      return chart.series.length * chart.categories.length;
    case "heatmap":
      return chart.x.length * chart.y.length;
    case "pie":
      return chart.slices.length;
    case "gauge":
      return 1;
  }
}

/** The chart types Pagestone draws. */
export type ChartType = ChartSpec["type"];

export const CHART_TYPES: readonly ChartType[] = ["line", "bar", "pie", "gauge", "heatmap"];
