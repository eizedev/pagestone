// Whether a block stays readable in a column of a given width, in points: a chart at the size of
// its text token, a table at that of the body. Each needs a fixed narrowest column, named in the
// docs (docs/reference/layout-blocks.md#columns), and a chart also its legend, its labels uncut
// and its value clear of its arc (charts/echarts/fit.ts). A columns block whose block does not
// fit stacks its columns (columns.ts).
import type { ContentBlock } from "../schema/types.ts";
import { chartBlockFits } from "./chart.ts";
import type { BlockContext } from "./context.ts";

/** The narrowest column of a chart of each type, in points. */
const CHART_MIN_WIDTH_PT = Object.freeze({
  line: 180,
  bar: 180,
  heatmap: 180,
  pie: 120,
  gauge: 120,
});

/** The width each column of a table needs, in points. */
const TABLE_COLUMN_MIN_PT = 45;

/** The columns a table block shows: those it names, or every column of its data set. */
function shownColumns(block: Extract<ContentBlock, { type: "table" }>, context: BlockContext) {
  if (block.columns !== undefined) return block.columns.length;
  // a data set the request does not have fails when the table renders
  return context.data(block.data)?.columns.length ?? 0;
}

/** Whether `block` stays readable in a column `width` points wide. */
export function fitsColumn(block: ContentBlock, width: number, context: BlockContext): boolean {
  switch (block.type) {
    case "chart": {
      const least = Object.hasOwn(CHART_MIN_WIDTH_PT, block.chart)
        ? CHART_MIN_WIDTH_PT[block.chart]
        : 0;
      return width >= least && chartBlockFits(block, context, width);
    }
    case "table":
      return width >= shownColumns(block, context) * TABLE_COLUMN_MIN_PT;
    default:
      return true;
  }
}
