// pivotkit's grid of a pivot, its long texts counted against the block's byte limit before they are
// made. pivotkit bounds how many cells a grid has, not how long their texts are, and two of them
// repeat a text of the data: the value of a cell, which `listUnique` joins from all the texts of its
// rows, again in every subtotal; and the label of a subtotal, whose template `labels.total` may name
// the group many times. The other labels stand once for each group, so the data bounds them.
import {
  toGrid,
  type Grid,
  type GridCell,
  type Labels,
  type Limits,
  type PivotResult,
  type View,
} from "pivotkit-core";
import type { ResolvedLocale } from "../../locale/resolve.ts";
import { byteCounter, htmlBytes, type BlockLimits } from "../limits.ts";
import { valueFormat } from "./grid.ts";

/** What stands for the group's label in the template of a subtotal's label. */
const GROUP_LABEL = "{label}";

/** Whether a cell holds the label of a subtotal, not the name of a value under its column. */
const isSubtotalLabel = (cell: GridCell) =>
  cell.kind !== "value" && cell.total === 1 && !("valueIndex" in cell);

/** The aggregator that makes a text of its own, from all the texts of a cell's rows. */
const LISTS = "listUnique";

/**
 * The view with each sort by a list of texts as the sort by label it is: pivotkit reads a value that
 * is no number as empty when it sorts, and orders groups whose values are all empty by their labels,
 * in the same direction. Sorted by the lists, it would make and keep one for every group first.
 */
export function withoutListSorts(view: View): View {
  const sort = view.sort.map((spec) =>
    spec.by === "value" && spec.value?.agg === LISTS
      ? { field: spec.field, by: "label" as const, order: spec.order }
      : spec,
  );
  return { ...view, sort };
}

/**
 * The result with its texts counted as toGrid() asks for them, once for each cell it prints. A text
 * counts as it prints: the format of a number may leave little of it. A list counts as it is made,
 * since it takes that memory also where its format prints nothing of it.
 */
function countedValues(
  result: PivotResult,
  locale: ResolvedLocale,
  limits: BlockLimits,
): PivotResult {
  const count = byteCounter(limits);
  // as toGrid() formats a text; numbers and dates print a few characters
  const formats = result.values.map(({ agg, format }, i) => {
    if (result.valueTypes[i] !== "text") return undefined;
    return agg === LISTS ? String : valueFormat(format ?? "text", locale);
  });
  return {
    ...result,
    display(row, col, valueIndex) {
      const value = result.display(row, col, valueIndex);
      const format = formats[valueIndex];
      if (value !== null && format !== undefined) count(htmlBytes(format(value)));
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

/** toGrid() for a report in `locale` and a block within `limits`. */
export function countedGrid(
  result: PivotResult,
  options: { locale: ResolvedLocale; labels: Labels; limits: Partial<Limits> },
  limits: BlockLimits,
): Grid {
  const { locale, labels } = options;
  const grid = toGrid(countedValues(result, locale, limits), {
    locale: locale.dates,
    labels: { ...labels, total: GROUP_LABEL },
    limits: options.limits,
  });
  return withSubtotals(grid, labels.total, limits);
}
