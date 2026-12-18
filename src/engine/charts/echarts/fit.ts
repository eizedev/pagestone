// Whether a chart stays understandable at its size, without dropping what it needs: a line or bar
// chart its legend, a pie its labels uncut, a gauge its value clear of the arc. Where it does not, a
// columns block stacks its columns rather than print it so (blocks/fit.ts, #283).
import type { ChartSpec } from "../spec.ts";
import { legendFits } from "./cartesian.ts";
import type { Context } from "./options.ts";
import { gaugeRadius, gaugeValue } from "./gauge.ts";
import { pieFits } from "./pie.ts";

/** Whether `chart`, checked, stays understandable drawn in `ctx`. */
export function fitsChart(ctx: Context, chart: ChartSpec): boolean {
  switch (chart.type) {
    case "line":
    case "bar":
      return legendFits(ctx, chart);
    case "pie":
      return pieFits(ctx, chart);
    case "gauge":
      return gaugeValue(ctx, chart, gaugeRadius(ctx, chart)) !== undefined;
    case "heatmap":
      return true;
  }
}
