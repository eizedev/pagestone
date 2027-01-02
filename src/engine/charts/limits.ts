// The limits of a chart, with the reason for each, and the error a chart fails with. A caller's
// chart is untrusted, and ECharts lays it out in one synchronous call that no timeout can stop:
// these limits are checked before ECharts sees anything. These are the defaults; the operator sets
// them (limits.chart.*, settings/settings.ts), never a caller, and docs/concepts/charts.md says
// what raising them costs. The range a value may have (check.ts) is no setting.
import { atLimit, type LimitMet } from "../settings/raise.ts";
import { tokenPath } from "../tokens/drawing.ts";

/** The limits one chart is checked against. */
export interface ChartLimits {
  /**
   * The most characters a title, a label, a category or a series name may have. A label that is
   * too long for its room is wrapped and shortened with an ellipsis in the chart; this limit keeps
   * the text that is measured and shortened small.
   */
  readonly labelLength: number;
  /** The most series of a line or bar chart. A legend with more is not readable on a page. */
  readonly series: number;
  /** The most categories of an axis, or slices of a pie. */
  readonly categories: number;
  /**
   * The most values a chart may hold: series times categories, or heatmap cells. Each becomes at
   * least one SVG element, and the layout's time grows with them.
   */
  readonly values: number;
  /** The most UTF-8 bytes of SVG a chart may become. */
  readonly outputBytes: number;
}

export const CHART_LIMITS: ChartLimits = Object.freeze({
  labelLength: 200,
  series: 24,
  categories: 1000,
  values: 10_000,
  outputBytes: 4 * 1024 * 1024,
});

/**
 * The largest value a chart draws, either sign: a thousand trillion, past any amount a report
 * shows, and small enough that the sums and ranges of the layout stay finite and exact.
 */
export const CHART_VALUE_MAX = 1e15;

/**
 * The size the largest value of a chart must reach, either sign, unless all its values are 0: the
 * mirror of CHART_VALUE_MAX. ECharts labels an axis with at most 20 decimals, so an axis of values
 * below about 1e-19 would have no labels; Pagestone refuses such a chart itself, whatever ECharts'
 * mode (#261). A smaller value beside larger ones draws.
 */
export const CHART_VALUE_MIN = 1e-15;

/** The largest date, either side of 1970, as milliseconds: the range JavaScript dates have. */
export const CHART_DATE_MAX_MS = 8.64e15;

/** The size a chart may be drawn at, in points: from a small inline chart to an A3 page. */
export const CHART_SIZE_PT = Object.freeze({ min: 36, max: 1200 });

/** Why a chart was refused. Each code becomes a Problem Details type in the REST API later. */
export type ChartErrorCode =
  /** The chart is no chart Pagestone knows: an unknown type, a missing or wrong field. */
  | "chart-shape"
  /**
   * A value that is no finite number or is beyond CHART_VALUE_MAX, values whose largest is below
   * CHART_VALUE_MIN but not 0, a date beyond CHART_DATE_MAX_MS, or values ECharts cannot lay out,
   * such as a range too small to divide.
   */
  | "chart-value"
  /** A title, label, category or series name over `labelLength`. */
  | "chart-label-too-long"
  /** More series than `series`. */
  | "chart-too-many-series"
  /** More categories or slices than `categories`. */
  | "chart-too-many-categories"
  /** More values than `values`. */
  | "chart-too-many-values"
  /** A width or height outside CHART_SIZE_PT, or an id the SVG cannot use. */
  | "chart-option"
  /** A design token the chart cannot use, such as a colour in a form it does not read. */
  | "chart-design"
  /** The SVG is larger than `outputBytes`. */
  | "chart-output-too-large";

/**
 * A chart Pagestone refuses to draw. The message names the field and the limit, never a label or a
 * value: both can be customer data, and messages reach logs and answers. A chart block's error
 * carries the block's place in the report in `path`, which renderDocument puts in front; a chart
 * drawn on its own has "", or the part of the chart that failed, such as `/series/0/values/2`.
 */
export class ChartError extends Error {
  readonly code: ChartErrorCode;
  path = "";
  /**
   * For an error in one part of the chart, what is wrong with it, without naming the part: the
   * chart block puts the field and the row in front (blocks/chart-errors.ts). "" otherwise.
   */
  fault = "";
  /** For a code of a limit: which one, for the problem's hint. */
  met?: LimitMet;

  constructor(code: ChartErrorCode, message: string) {
    super(message);
    this.name = "ChartError";
    this.code = code;
  }
}

/** The limit each code of a limit stands for. */
const LIMIT_OF: Readonly<Partial<Record<ChartErrorCode, keyof ChartLimits>>> = {
  "chart-label-too-long": "labelLength",
  "chart-too-many-series": "series",
  "chart-too-many-categories": "categories",
  "chart-too-many-values": "values",
  "chart-output-too-large": "outputBytes",
};

/** `error` with the limit its code stands for, whose value is `limit`; any other error as it is. */
export function overChart(error: ChartError, limit: number): ChartError {
  const name = LIMIT_OF[error.code];
  return name === undefined ? error : atLimit(error, { setting: `limits.chart.${name}`, limit });
}

/**
 * A design token a chart cannot use (chart-design). Its path is the token's place in its design,
 * such as `/tokens/color/chart/1`, or "" for the design as a whole, so no block's place goes in
 * front: a render puts the design's place in the request there where the request sent the token.
 */
export class ChartDesignError extends ChartError {
  constructor(message: string, token?: string) {
    super("chart-design", message);
    this.name = "ChartDesignError";
    this.path = tokenPath(token);
  }
}
