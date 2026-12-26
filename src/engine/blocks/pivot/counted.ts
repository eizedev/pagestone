// pivotkit's grid of a pivot, its long texts counted against the block's byte limit before they are
// made. pivotkit bounds how many cells a grid has, not how long their texts are, and two of them
// repeat a text of the data: the value of a cell, which `listUnique` joins from all the texts of its
// rows, again in every subtotal; and the label of a subtotal, whose template `labels.total` may name
// the group many times. The other labels stand once for each group, so the data bounds them.
import { toGrid, type Grid, type GridCell, type Labels, type PivotResult } from "pivotkit-core";
import { byteCounter, htmlBytes, type BlockLimits } from "../limits.ts";

/** What stands for the group's label in the template of a subtotal's label. */
const GROUP_LABEL = "{label}";

/** Whether a cell holds the label of a subtotal, not the name of a value under its column. */
const isSubtotalLabel = (cell: GridCell) =>
  cell.kind !== "value" && cell.total === 1 && !("valueIndex" in cell);

/** The result with its texts counted as toGrid() asks for them, once for each cell it prints. */
function countedValues(result: PivotResult, limits: BlockLimits): PivotResult {
  const count = byteCounter(limits);
  return {
    ...result,
    display(row, col, valueIndex) {
      const value = result.display(row, col, valueIndex);
      // a number or a date prints in a format, a few characters long
      if (typeof value === "string" && result.valueTypes[valueIndex] === "text") {
        count(htmlBytes(value));
      }
      return value;
    },
  };
}

/** `grid`, whose subtotals have the group's label alone, with `template` in its place. */
function withSubtotals(grid: Grid, template: string, limits: BlockLimits): Grid {
  const count = byteCounter(limits);
  const named = template.split(GROUP_LABEL).length - 1;
  const filled = (cell: GridCell | null) => {
    if (cell === null || !isSubtotalLabel(cell)) return cell;
    if (named > 0) count(named * htmlBytes(cell.text));
    return { ...cell, text: template.replaceAll(GROUP_LABEL, () => cell.text) };
  };
  return { ...grid, rows: grid.rows.map((cells) => cells.map(filled)) };
}

/** toGrid(), for a block within `limits`. */
export function countedGrid(
  result: PivotResult,
  { labels, ...options }: NonNullable<Parameters<typeof toGrid>[1]> & { labels: Labels },
  limits: BlockLimits,
): Grid {
  const alone = { ...labels, total: GROUP_LABEL };
  const grid = toGrid(countedValues(result, limits), { ...options, labels: alone });
  return withSubtotals(grid, labels.total, limits);
}
