// A pivot block as HTML: a pivotkit view over a data set, computed by pivotkit-core, so its numbers
// are the ones pivotkit shows for the same view and rows. Pagestone checks the view with pivotkit's
// normalize() (view.ts), computes it with pivotkit's limits for a view from outside, and prints the
// grid through the table's styling and chunks (grid.ts, table/print.ts). The report's locale
// decides how the pivot reads, as for every block: a view's own `formatting.locale` does not apply.
import {
  computePivot,
  LIMITS,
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
import { BLOCK_LIMITS, BlockError, overBlock, type BlockLimits } from "../limits.ts";
import { atLimit } from "../../settings/raise.ts";
import { printTable } from "../table/print.ts";
import { encodeTable } from "./data.ts";
import { printedGrid } from "./grid.ts";
import { GROUP_LABEL, withSubtotals } from "./totals.ts";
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

/**
 * The limits of pivotkit's that grow with what a pivot prints: the groups of its row and column
 * trees and the cells of its grid. Each group prints at least one cell, so both are bound by the
 * cells the pivot may print: the block's limit, or the room left in the report's print budget when
 * that is less. So a pivot past the budget stops while pivotkit builds its trees, or before it
 * builds its grid. A view that collapses groups prints fewer cells than it has groups; it is bound
 * as if it showed them all.
 */
const PRINTED = ["groups", "cells"] as const;

function cellsFor(limits: BlockLimits, context: BlockContext) {
  const { budget } = context;
  const room = budget === undefined ? Infinity : budget.room("printedCells");
  // pivotkit takes no limit under 1, and every pivot prints a cell
  if (budget !== undefined && room < 1) budget.over("printedCells");
  const cells = Math.min(limits.pivotCells, room);
  const bound = Object.fromEntries(PRINTED.map((name) => [name, Math.min(LIMITS[name], cells)]));
  return { cells, limits: outsideLimits(bound), byBudget: room < limits.pivotCells };
}

/**
 * pivotkit's `pivotCells` for a view that may print `cells`. pivotkit aggregates a cell for each
 * pair of a row group and a column group the rows have, and for each level of subtotal above them:
 * (row fields + 1) x (column fields + 1) per pair. Each pair prints a cell for every value, so a
 * pivot with more pairs than `cells / values` cannot print, and stops before pivotkit stores them.
 * A view that collapses groups is bound as if it showed them all, as for the groups above.
 * At the block's default of 20,000 cells, with one value and two fields on each axis, that is
 * 180,000 aggregated cells instead of pivotkit's 2,000,000. Measured with 100,000 rows, the
 * default data limit, on a laptop: a pivot rejected here took at most about 45 MiB of heap
 * and 0.25 s, 0.6 s on a busy machine. At pivotkit's default the same pivots took 57 to 85 MiB.
 * The time is mostly reading the rows and building the groups, which every pivot of them takes.
 *
 * pivotkit's `work`, its cell updates, is left at its default of 100,000,000. It grows with the
 * data's rows, not with what prints: a pivot of 100,000 rows into a few cells needs millions of
 * updates. At that default, the heaviest pivots that print took about 150 to 200 ms.
 *
 * Returns the bound, and whether the printed cells set it (`byCells`): when they allow more
 * than pivotkit's own ceiling, the pivot meets pivotkit's limit instead.
 * @internal exported for its test
 */
export function aggregatedFor(
  view: { readonly [part in "rows" | "cols" | "values"]: readonly unknown[] },
  cells: number,
): { pivotCells: number; byCells: boolean } {
  const perPair = (view.rows.length + 1) * (view.cols.length + 1);
  const values = Math.max(1, view.values.length);
  const printable = Math.ceil(cells / values) * perPair;
  return {
    pivotCells: Math.min(LIMITS.pivotCells, printable),
    byCells: printable <= LIMITS.pivotCells,
  };
}

/**
 * pivotkit's error for a view or a limit, as a BlockError, or the ReportTooLargeError when the
 * budget set the limit pivotkit met; any other error is a programmer's. `byCells` names the limits
 * the printed cells set, which the caller reads as cells.
 */
function blockErrorOf(
  error: unknown,
  limits: BlockLimits,
  bounds: { byBudget: boolean; byCells: readonly string[] },
  context: BlockContext,
): unknown {
  if (!(error instanceof PivotkitError)) return error;
  if (error.code === "INVALID_VIEW") {
    const issues = Array.isArray(error.details.issues) ? error.details.issues : [];
    return new PivotViewError(errorsOf(issues));
  }
  if (error.code !== "LIMIT_EXCEEDED") return error;
  const limit = typeof error.details.limit === "string" ? error.details.limit : "";
  const printed = bounds.byCells.includes(limit);
  if (printed && bounds.byBudget) context.budget?.over("printedCells");
  const message = printed
    ? `Has more than ${String(limits.pivotCells)} cells, the most a pivot prints.`
    : `Needs more than pivotkit's limit ${limit} allows.`;
  const ways = ["Show fewer fields", "filter the rows"];
  if (printed) return overBlock(message, "pivotCells", limits.pivotCells, ways, "/view");
  // pivotkit's own limit is fixed, so no setting raises it
  return atLimit(new BlockError("block-too-large", message, "/view"), { ways });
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
  const labels = labelsOf(block, context.locale.language);
  const grid = toGrid(result, { locale, labels: { ...labels, total: GROUP_LABEL }, limits });
  return withSubtotals(grid, labels.total, { ...BLOCK_LIMITS, ...context.limits });
}

export function renderPivot(block: PivotBlock, context: BlockContext): Html {
  const limits = { ...BLOCK_LIMITS, ...context.limits };
  // what the pivot prints counts against pivotkit's limits before it allocates it
  const { cells, limits: pivotLimits, byBudget } = cellsFor(limits, context);
  // pivotkit's pivotCells reads as cells only where the printed cells set it, not its own ceiling
  const byCells: string[] = [...PRINTED];
  let grid: Grid;
  try {
    const table = dataOf(block, context);
    const data = encodeTable(table, context.locale.timeZone, pivotLimits);
    const checked = checkedView(block.view, data, pivotLimits, table.columnAdvice);
    const view = { ...checked, formatting: { ...checked.formatting, locale: null } };
    const aggregated = aggregatedFor(view, cells);
    if (aggregated.byCells) byCells.push("pivotCells");
    const pivotCells = aggregated.pivotCells;
    grid = gridOf(data, view, block, context, { ...pivotLimits, pivotCells });
  } catch (error) {
    throw blockErrorOf(error, limits, { byBudget, byCells }, context);
  }
  if (grid.bodyRows.length > limits.pivotRows) {
    const message = `Has more than ${String(limits.pivotRows)} rows, the most a pivot prints.`;
    const ways = ["Filter the rows", "show fewer fields on the rows"];
    throw overBlock(message, "pivotRows", limits.pivotRows, ways, "/view");
  }
  // the columns of items count, not the subtotal and grand total columns beside them
  const itemColumns = grid.dataColumns.filter((column) => column.total === 0).length;
  if (itemColumns > limits.pivotValueColumns) {
    const message = `Has more than ${String(limits.pivotValueColumns)} columns of values, the most a pivot prints.`;
    const ways = ["Put a field on the rows instead of the columns", "show fewer values"];
    throw overBlock(message, "pivotValueColumns", limits.pivotValueColumns, ways, "/view");
  }
  return printTable(printedGrid(grid, context.locale, limits), limits, context);
}
