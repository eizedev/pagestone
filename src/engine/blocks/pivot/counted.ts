// pivotkit's grid of a pivot, its long texts counted against the block's byte limit before they are
// made. pivotkit bounds how many cells a grid has, not how long their texts are, and two of them
// repeat a text of the data: the value of a cell, which `listUnique` joins from all the texts of its
// rows, again in every subtotal; and the label of a subtotal, whose template `labels.total` may name
// the group many times. The other labels stand once for each group, so the data bounds them. Work
// pivotkit repeats for each group or cell of long or many texts is taken out of its way here too.
import {
  toGrid,
  type Encoded,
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

/** The most spellings of month or day names a field sorts by the calendar with. */
const CALENDAR_SPELLINGS = 500;

/**
 * The view with a sort by label for each field of month or day names in more spellings than a report
 * has, and without a sort of its own: the order docs/reference/blocks.md promises for such a field,
 * where pivotkit would sort it by the calendar.
 */
export function withoutLongCalendars(view: View, data: Encoded): View {
  const shown = new Set([...view.rows, ...view.cols]);
  // a sort of a field the pivot does not show does nothing; left in, it takes a place of pivotkit's limit
  const sort = view.sort.filter(({ field }) => shown.has(field));
  const sorted = new Set(sort.map(({ field }) => field));
  const long = data.schema.fields
    .filter(({ name, order = [] }) => order.length > CALENDAR_SPELLINGS && !sorted.has(name))
    .map(({ name }) => name)
    .filter((name) => shown.has(name))
    .map((field) => ({ field, by: "label" as const, order: "asc" as const }));
  return { ...view, sort: [...sort, ...long] };
}

/**
 * More characters than the exact decimal digits of any number JavaScript has (at most 1,077). A
 * longer text prints as a text that is no number: read as one, it would be read again in every cell.
 */
const LONGEST_NUMBER = 1100;

/** How a text prints in `format`, which may be one of numbers or dates. */
function textFormat(format: string, locale: ResolvedLocale): (text: string) => string {
  const print = valueFormat(format, locale);
  // a text that is no number prints as it is, or not at all, such as in the format "bytes"
  const printsText = print("x") === "x";
  return (text) => (text.length <= LONGEST_NUMBER ? print(text) : printsText ? text : "");
}

/** A list of one number with a decimal comma; more of them have "; " between them. */
const ONE_NUMBER = /^([^\s,]+),([^\s,]+)$/;

/**
 * How a list of the distinct numbers of a column prints in `format`. pivotkit writes them with the
 * decimal mark of the locale, but its formats read a number only with a point: a list of one, such
 * as a target all rows of a group share, would lose its format, a percent sign included.
 */
const numbersFormat = (format: string, locale: ResolvedLocale): ((text: string) => string) => {
  const print = textFormat(format, locale);
  return format === "text" ? print : (text) => print(text.replace(ONE_NUMBER, "$1.$2"));
};

/**
 * The result with its texts as they print, counted as toGrid() asks for them, once for each cell. A
 * list counts as it is made, since it takes that memory also where its format prints nothing of it.
 */
function countedValues(
  result: PivotResult,
  locale: ResolvedLocale,
  limits: BlockLimits,
): PivotResult {
  const count = byteCounter(limits);
  const isText = (valueIndex: number) => result.valueTypes[valueIndex] === "text";
  const isNumberList = ({ agg, field }: View["values"][number]) =>
    agg === LISTS && field !== null && result.encoded.column(field)?.type === "number";
  const formats = result.values.map((value, i) => {
    if (!isText(i)) return undefined;
    return (isNumberList(value) ? numbersFormat : textFormat)(value.format ?? "text", locale);
  });
  // a text stands in the grid as it prints, so toGrid() has nothing left to format
  const values = result.values.map((value, i) =>
    isText(i) ? { ...value, format: "text" } : value,
  );
  return {
    ...result,
    values,
    view: { ...result.view, values },
    display(row, col, valueIndex) {
      const value = result.display(row, col, valueIndex);
      const format = formats[valueIndex];
      if (value === null || format === undefined) return value;
      const text = String(value);
      const printed = format(text);
      count(htmlBytes(result.values[valueIndex]?.agg === LISTS ? text : printed));
      return printed;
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
