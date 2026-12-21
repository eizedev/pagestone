// Charts with ECharts, rendered on the server to SVG without a browser: ECharts' server-side mode
// (`ssr: true` with the SVG renderer), from the build in library.ts. The chart is checked against
// its limits before ECharts sees it, ECharts gets an option Pagestone built (never one from the
// caller), and its SVG passes the chart's profile of the SVG check (svg/chart.ts).
import { tokens } from "../../tokens/generated/default.ts";
import { cssPixels } from "../../tokens/values.ts";
import { checkChart } from "../check.ts";
import type { DateFormatSpec, NumberFormatSpec } from "../../locale/format.ts";
import type { ResolvedLocale } from "../../locale/resolve.ts";
import { chartFormats } from "../formats.ts";
import { CHART_LIMITS, CHART_SIZE_PT, ChartError, overChart, type ChartLimits } from "../limits.ts";
import type { Renderer } from "../renderer.ts";
import { chartValues, type ChartSpec } from "../spec.ts";
import type { BudgetCounter } from "../../budget.ts";
import { ID_PREFIX, sanitiseSvg } from "../../svg/chart.ts";
import { SvgRefusal } from "../../svg/refusal.ts";
import { warning, type Warn } from "../../warnings.ts";
import { chartTheme, type ChartDesign } from "../theme.ts";
import { cartesianOption } from "./cartesian.ts";
import { heatmapOption } from "./heatmap.ts";
import { init } from "./library.ts";
import "./measure.ts";
import { fitsChart } from "./fit.ts";
import { gaugeOption } from "./gauge.ts";
import { withNothing, type Context, type EChartsOption } from "./options.ts";
import { checkPercentPie, pieOption } from "./pie.ts";
import { atLimit } from "../../settings/raise.ts";
import { limitsWith } from "../../util/limits.ts";

/** How a chart is drawn: its size, its ids, its locale and formats, and the design. */
export interface ChartRenderOptions {
  /** The width in points, from CHART_SIZE_PT's min to its max. */
  readonly width: number;
  /** The height in points, from CHART_SIZE_PT's min to its max. */
  readonly height: number;
  /**
   * The start of every id in the SVG, unique on the page, such as `ps-chart-3`: lower-case letters,
   * digits and `-`, starting with a letter, up to 64 characters.
   */
  readonly id: string;
  /** The request's locale, resolved per aspect: numbers and dates show in it. */
  readonly locale: ResolvedLocale;
  /** How values show; a plain number in the numbers locale without it. */
  readonly valueFormat?: NumberFormatSpec;
  /** How categories that are dates show; what each date holds without it. */
  readonly dateFormat?: DateFormatSpec;
  /** The design tokens as CSS text; the default design without them. */
  readonly design?: ChartDesign;
  /** Limits to use instead of the defaults in CHART_LIMITS. */
  readonly limits?: Partial<ChartLimits>;
  /** The report's print budget, which counts the chart's values against `chartValues`. */
  readonly budget?: BudgetCounter | undefined;
  /** What takes the chart's warnings, each at a part of the chart such as `/categories`. */
  readonly warn?: Warn | undefined;
}

function size(value: number, name: string): number {
  if (Number.isFinite(value) && value >= CHART_SIZE_PT.min && value <= CHART_SIZE_PT.max) {
    // ECharts lays out in CSS pixels, a page is measured in points
    return cssPixels({ value, unit: "pt" });
  }
  throw new ChartError(
    "chart-option",
    `${name} must be ${String(CHART_SIZE_PT.min)} to ${String(CHART_SIZE_PT.max)} points.`,
  );
}

function option(ctx: Context, chart: ChartSpec): EChartsOption {
  const drawn = typeOption(ctx, chart);
  if (chartValues(chart) > 0) return drawn;
  // at the block's data set, which has no rows to draw
  ctx.warn(warning("chart-data-empty", "The data set has no rows, so the plot is empty.", "/data"));
  return withNothing(ctx, drawn);
}

function typeOption(ctx: Context, chart: ChartSpec): EChartsOption {
  switch (chart.type) {
    case "line":
    case "bar":
      return cartesianOption(ctx, chart);
    case "pie":
      return pieOption(ctx, chart);
    case "gauge":
      return gaugeOption(ctx, chart);
    case "heatmap":
      return heatmapOption(ctx, chart);
  }
}

/** ECharts' SVG of an option, with the instance disposed of whatever happens. */
function draw(option: EChartsOption, width: number, height: number): string {
  const chart = init(null, null, { renderer: "svg", ssr: true, width, height, locale: "EN" });
  try {
    chart.setOption(option);
    return chart.renderToSVGString({ useViewBox: true });
  } finally {
    chart.dispose();
  }
}

/**
 * The default limits with those of the options, checked as renderPdf checks them (limitsWith), but
 * refused as a ChartError `chart-option`: only a chart drawn from code gets here with a wrong one.
 * A request reaches `chart-option` through a page too narrow for the chart (size()).
 */
function chartLimits(replace: Partial<ChartLimits> = {}): ChartLimits {
  try {
    return limitsWith(CHART_LIMITS, replace, { option: "limits" });
  } catch (error) {
    if (error instanceof RangeError)
      throw new ChartError("chart-option", `The option ${error.message}.`);
    throw error;
  }
}

/**
 * ECharts' SVG of a checked chart. ECharts throws plain errors for values it cannot lay out, such
 * as a range too small to divide: those become a ChartError without their message.
 */
function drawChart(ctx: Context, chart: ChartSpec): string {
  try {
    return draw(option(ctx, chart), ctx.width, ctx.height);
  } catch (error) {
    if (error instanceof ChartError) throw error;
    throw new ChartError("chart-value", "The chart has values that cannot be laid out.");
  }
}

/**
 * The checked chart. An object from JavaScript can throw from a getter or a proxy while it is
 * read: that becomes a chart-shape error without its message, which could hold anything.
 */
function checkCaller(input: ChartSpec, limits: ChartLimits): ChartSpec {
  try {
    return checkChart(input, limits);
  } catch (error) {
    if (error instanceof ChartError) throw error;
    throw new ChartError("chart-shape", "The chart could not be read.");
  }
}

/**
 * ECharts' SVG through the chart's profile of the SVG check. ECharts draws what Pagestone asked
 * for, so the check can only refuse it for its size: more elements or references than an SVG may
 * hold.
 */
function checkedSvg(svg: string, id: string): string {
  try {
    return sanitiseSvg(svg, id);
  } catch (error) {
    if (!(error instanceof SvgRefusal)) throw error;
    // fixed (svg/check.ts), so no setting raises it
    const message = "The chart draws more than an SVG may hold.";
    throw atLimit(new ChartError("chart-output-too-large", message), {});
  }
}

/**
 * The SVG of a chart, or a ChartError for a chart or option it refuses, and a ReportTooLargeError
 * when its values take the report over `chartValues` in `options.budget`. ECharts draws on the
 * server in one synchronous call, so a chart block renders with the other blocks; echartsRenderer
 * gives the same behind the Renderer interface.
 */
export function renderChart(input: ChartSpec, options: ChartRenderOptions): string {
  const limits = chartLimits(options.limits);
  const width = size(options.width, "width");
  const height = size(options.height, "height");
  if (typeof options.id !== "string" || !ID_PREFIX.test(options.id)) {
    throw new ChartError("chart-option", "id must be lower-case letters, digits and -.");
  }
  const theme = chartTheme(options.design ?? tokens);
  const chart = checkCaller(input, limits);
  // the values of all charts together, after the chart's own limits and before ECharts draws
  options.budget?.count("chartValues", chartValues(chart));
  const warn = options.warn ?? (() => undefined);
  if (chart.type === "pie") checkPercentPie(chart, options.valueFormat, warn);
  const formats = chartFormats(options.locale, options.valueFormat, options.dateFormat);
  const svg = checkedSvg(drawChart({ theme, formats, width, height, warn }, chart), options.id);
  if (Buffer.byteLength(svg, "utf8") > limits.outputBytes) {
    throw overChart(
      new ChartError(
        "chart-output-too-large",
        `The chart is larger than ${String(limits.outputBytes)} bytes.`,
      ),
      limits.outputBytes,
    );
  }
  return svg;
}

/**
 * Whether a chart stays understandable at the size of `options` (fit.ts). A chart that cannot be
 * drawn counts as fitting: renderChart then refuses it where its block renders.
 */
export function chartFits(
  input: ChartSpec,
  options: Omit<ChartRenderOptions, "id" | "budget">,
): boolean {
  try {
    const width = size(options.width, "width");
    const height = size(options.height, "height");
    const theme = chartTheme(options.design ?? tokens);
    const formats = chartFormats(options.locale, options.valueFormat, options.dateFormat);
    // the fit is measured, not drawn: the chart warns where it renders
    const warn = () => undefined;
    return fitsChart(
      { theme, formats, width, height, warn },
      checkCaller(input, chartLimits(options.limits)),
    );
  } catch (error) {
    if (error instanceof ChartError) return true;
    throw error;
  }
}

/** Line, bar, pie, gauge and heatmap charts as SVG, drawn by ECharts on the server. */
export const echartsRenderer: Renderer<ChartSpec, ChartRenderOptions> = {
  render(input, options) {
    // a promise also for a refusal, so a caller handles both in one place
    return new Promise((resolve) => {
      resolve(renderChart(input, options));
    });
  },
};
