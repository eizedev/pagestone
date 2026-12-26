// The labels of a pivot's subtotals, such as "North Total". pivotkit writes them from the template
// `labels.total`, which may name the group's label many times: written there, a long label would fill
// the memory before anything counts it. So pivotkit writes the group's label alone, and the template
// is filled in here, each label counted against the block's byte limit before it is made.
import type { Grid, GridCell } from "pivotkit-core";
import { checkOutput, htmlBytes, type BlockLimits } from "../limits.ts";

/** What stands for the group's label in the template, and the template that is only that label. */
export const GROUP_LABEL = "{label}";

/** Whether a cell holds the label of a subtotal, not the name of a value under its column. */
const isSubtotalLabel = (cell: GridCell) =>
  cell.kind !== "value" && cell.total === 1 && !("valueIndex" in cell);

/** `grid`, computed with GROUP_LABEL as its label of a subtotal, with `template` in its place. */
export function withSubtotals(grid: Grid, template: string, limits: BlockLimits): Grid {
  const named = template.split(GROUP_LABEL).length - 1;
  let bytes = 0;
  const filled = (cell: GridCell | null) => {
    if (cell === null || !isSubtotalLabel(cell)) return cell;
    bytes += named * htmlBytes(cell.text);
    checkOutput(bytes, limits);
    return { ...cell, text: template.replaceAll(GROUP_LABEL, () => cell.text) };
  };
  return { ...grid, rows: grid.rows.map((cells) => cells.map(filled)) };
}
