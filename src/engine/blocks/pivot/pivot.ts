// A pivot block as HTML: a pivotkit view over a data set, computed by pivotkit-core, so its numbers
// are the ones pivotkit shows for the same view and rows. Pagestone checks the view with pivotkit's
// normalize() (view.ts), computes it with pivotkit's limits for a view from outside, and prints the
// grid through the table's styling and chunks (grid.ts, table/print.ts). The report's locale
// decides how the pivot reads, as for every block: a view's own `formatting.locale` does not apply.
import {
  computePivot,
  outsideLimits,
  PivotkitError,
  reportLabels,
  toGrid,
  type Encoded,
  type Grid,
  type Labels,
  type Limits,
  type View,
} from "pivotkit-core";
import type { Html } from "../../html/html.ts";
import type { PivotBlock } from "../../schema/types.ts";
import { dataOf, type BlockContext } from "../context.ts";
import { BLOCK_LIMITS, BlockError, type BlockLimits } from "../limits.ts";
import { printTable } from "../table/print.ts";
import { encodeTable } from "./data.ts";
import { printedGrid } from "./grid.ts";
import { checkedView, errorsOf, PivotViewError } from "./view.ts";

/** The words pivotkit writes into a grid: its own in the report's language, the block's over them. */
function labelsOf(block: PivotBlock, language: string): Labels {
  const own = reportLabels(language);
  // picked by name: the schema allows these and no other
  const given = block.labels ?? {};
  return {
    ...own,
    total: given.total ?? own.total,
    grandTotal: given.grandTotal ?? own.grandTotal,
    blank: given.blank ?? own.blank,
    values: given.values ?? own.values,
    true: given.true ?? own.true,
    false: given.false ?? own.false,
  };
}

/** pivotkit's error for a view or a limit, as a BlockError; any other error is a programmer's. */
function blockErrorOf(error: unknown, limits: BlockLimits): unknown {
  if (!(error instanceof PivotkitError)) return error;
  if (error.code === "INVALID_VIEW") {
    const issues = Array.isArray(error.details.issues) ? error.details.issues : [];
    return new PivotViewError(errorsOf(issues));
  }
  if (error.code !== "LIMIT_EXCEEDED") return error;
  const limit = typeof error.details.limit === "string" ? error.details.limit : "";
  const message =
    limit === "cells"
      ? `Has more than ${String(limits.pivotCells)} cells, the most a pivot prints. Show fewer fields or filter the rows.`
      : `Needs more than pivotkit's limit ${limit} allows. Show fewer fields or filter the rows.`;
  return new BlockError("block-too-large", message, "/view");
}

function gridOf(
  data: Encoded,
  view: View,
  block: PivotBlock,
  context: BlockContext,
  limits: Partial<Limits>,
): Grid {
  const locale = context.locale.dates;
  // strict: an issue only the computation finds, such as a view made for another time zone, fails
  const result = computePivot(data, view, { locale, limits, strict: true });
  return toGrid(result, { locale, labels: labelsOf(block, context.locale.language), limits });
}

export function renderPivot(block: PivotBlock, context: BlockContext): Html {
  const limits = { ...BLOCK_LIMITS, ...context.limits };
  // the cells of the grid count against pivotkit's `cells` before it allocates them
  const pivotLimits = outsideLimits({ cells: limits.pivotCells });
  let grid: Grid;
  try {
    const data = encodeTable(dataOf(block, context), context.locale.timeZone, pivotLimits);
    const checked = checkedView(block.view, data, pivotLimits);
    const view = { ...checked, formatting: { ...checked.formatting, locale: null } };
    grid = gridOf(data, view, block, context, pivotLimits);
  } catch (error) {
    throw blockErrorOf(error, limits);
  }
  if (grid.bodyRows.length > limits.pivotRows) {
    const message = `Has more than ${String(limits.pivotRows)} rows, the most a pivot prints. Filter the rows or show fewer fields on the rows.`;
    throw new BlockError("block-too-large", message, "/view");
  }
  if (grid.columnCount > limits.pivotColumns) {
    const message = `Has more than ${String(limits.pivotColumns)} columns, the most a pivot prints. Put a field on the rows instead of the columns, or show fewer values.`;
    throw new BlockError("block-too-large", message, "/view");
  }
  return printTable(printedGrid(grid, context.locale), limits);
}
