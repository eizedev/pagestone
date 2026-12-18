// The narrowest column each block stays readable in, in points: a chart at the size of its text
// token, a table at that of the body. A columns block whose block needs more than its column stacks
// its columns (columns.ts). The widths are fixed, so a report's author can tell from the docs
// (docs/reference/blocks.md#columns) where a block fits.
import type { ContentBlock } from "../schema/types.ts";
import type { BlockContext } from "./context.ts";

/** The narrowest column of a chart of each type, in points. */
export const CHART_MIN_WIDTH_PT = Object.freeze({
  line: 180,
  bar: 180,
  heatmap: 180,
  pie: 120,
  gauge: 120,
});

/** The width each column of a table needs, in points. */
export const TABLE_COLUMN_MIN_PT = 45;

/** The columns a table block shows: those it names, or every column of its data set. */
function shownColumns(block: Extract<ContentBlock, { type: "table" }>, context: BlockContext) {
  if (block.columns !== undefined) return block.columns.length;
  // a data set the request does not have fails when the table renders
  return context.data(block.data)?.columns.length ?? 0;
}

/** The narrowest column `block` stays readable in, in points; 0 for a block that fits any. */
export function minimumWidth(block: ContentBlock, context: BlockContext): number {
  switch (block.type) {
    case "chart":
      return Object.hasOwn(CHART_MIN_WIDTH_PT, block.chart) ? CHART_MIN_WIDTH_PT[block.chart] : 0;
    case "table":
      return shownColumns(block, context) * TABLE_COLUMN_MIN_PT;
    default:
      return 0;
  }
}
