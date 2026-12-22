// The rows a table block shows: its columns found in the data set, the rows sorted and limited.
// Every name is looked up in the data set's list of columns, never as an object key, and an error
// names the block's field, never a value from the data; the column's name only with the setting
// render.namesInProblems (problem-names.ts).
import type { Cell, Table } from "../../data/table.ts";
import type { ResolvedLocale } from "../../locale/resolve.ts";
import { textOrder } from "../../locale/collate.ts";
import type { TableBlock } from "../../schema/types.ts";
import { nameColumns } from "../../problem-names.ts";
import { BlockError } from "../limits.ts";

/** The rows a table shows, in the order it shows them. */
export interface Selection {
  /** The index in the data set of each column shown, in order. */
  readonly columns: readonly number[];
  readonly rows: readonly (readonly Cell[])[];
}

/**
 * The index of a named column of the data set, or a BlockError at `path`. Names match exactly; the
 * message says when only the case differs. It names the column only with render.namesInProblems:
 * a column name can be customer data.
 */
export function columnIndex(table: Table, name: string, path: string): number {
  const index = table.columns.indexOf(name);
  if (index < 0) {
    const lower = name.toLowerCase();
    const otherCase = table.columns.some((column) => column.toLowerCase() === lower);
    const hint = otherCase
      ? "The data set has it in other capitals: names match exactly, case included."
      : "Names match exactly, case included.";
    const error = new BlockError(
      "block-column-missing",
      `The block names a column the data set does not have. ${hint}`,
      path,
    );
    if (table.delimiterAdvice !== undefined) error.hint = table.delimiterAdvice;
    throw nameColumns(error, name);
  }
  return index;
}

/** The place of a kind of value in a sort: values of one kind stay together, empty ones last. */
function rank(cell: Cell): number {
  if (typeof cell === "number") return 0;
  if (typeof cell === "string") return 1;
  if (typeof cell === "boolean") return 2;
  return cell === null ? 4 : 3;
}

/** Compares two values of a column; empty values are left to the caller. */
function compareCells(a: Cell, b: Cell, text: (a: string, b: string) => number): number {
  const kind = rank(a) - rank(b);
  if (kind !== 0) return kind;
  if (typeof a === "string" && typeof b === "string") return text(a, b);
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  if (a !== null && b !== null && typeof a === "object" && typeof b === "object") {
    return a.ms - b.ms;
  }
  return 0;
}

type Key = { index: number; sign: 1 | -1 };

function sorted(rows: readonly (readonly Cell[])[], keys: readonly Key[], locale: ResolvedLocale) {
  if (keys.length === 0) return rows;
  const text = textOrder(locale);
  // Array.prototype.sort is stable, so rows that compare equal keep the order of the data
  return rows.toSorted((a, b) => {
    for (const { index, sign } of keys) {
      const x = a[index] ?? null;
      const y = b[index] ?? null;
      // empty values come last in either order
      if (x === null || y === null) {
        if (x !== y) return x === null ? 1 : -1;
        continue;
      }
      const order = compareCells(x, y, text);
      if (order !== 0) return sign * order;
    }
    return 0;
  });
}

/** The columns and rows a table block shows, after sorting and its row limit. */
export function selectRows(block: TableBlock, table: Table, locale: ResolvedLocale): Selection {
  const columns =
    block.columns?.map((column, i) =>
      columnIndex(table, column.column, `/columns/${String(i)}/column`),
    ) ?? table.columns.map((_, index) => index);
  const keys = (block.sort ?? []).map((key, i): Key => ({
    index: columnIndex(table, key.column, `/sort/${String(i)}/column`),
    sign: key.order === "descending" ? -1 : 1,
  }));
  const rows = sorted(table.rows, keys, locale);
  return { columns, rows: block.limit === undefined ? rows : rows.slice(0, block.limit) };
}
