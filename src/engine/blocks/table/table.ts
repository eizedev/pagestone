// A table block as HTML: the rows a block selects, in its columns and formats, printed in chunks
// (print.ts).
import type { Cell, Table } from "../../data/table.ts";
import { markup, type Html } from "../../html/html.ts";
import type { TableBlock } from "../../schema/types.ts";
import { dataOf, type BlockContext } from "../context.ts";
import { BLOCK_LIMITS, byteCounter, htmlBytes, overBlock, type BlockLimits } from "../limits.ts";
import { columnFormat, type ColumnFormat } from "./cells.ts";
import { textNeed, widestNeed, type ColumnNeed } from "./measure.ts";
import { checkCells, printTable, td, type PrintedTable } from "./print.ts";
import { selectRows, type Selection } from "./rows.ts";
import { totals, type Sums } from "./total.ts";
import { widest } from "./widths.ts";

type TableTotal = NonNullable<TableBlock["total"]>;

interface Column {
  /** Its place in the data set. */
  index: number;
  label: string;
  format: ColumnFormat;
  /** Holds numbers only, so it aligns right. */
  numeric: boolean;
  width: ColumnNeed;
}

/**
 * Counts the cells of text, each as often as it prints: a table may name one column 200 times. The
 * headings are short, or stand in the data for each column.
 */
function countTexts({ columns, rows }: Selection, limits: BlockLimits): void {
  const count = byteCounter(limits);
  for (const row of rows) {
    for (const index of columns) {
      const cell = row[index];
      if (typeof cell === "string") count(htmlBytes(cell));
    }
  }
}

function columnsOf(
  block: TableBlock,
  table: Table,
  shown: Selection,
  context: BlockContext,
): Column[] {
  return shown.columns.map((index, position) => {
    const given = block.columns?.[position];
    const format = columnFormat(given, position, context.locale);
    const label = given?.label ?? table.columns[index] ?? "";
    let numeric = true;
    let width = textNeed({ text: label, bold: true, tabular: false, wraps: true });
    for (const row of shown.rows) {
      const cell = row[index] ?? null;
      if (cell !== null && typeof cell !== "number") numeric = false;
      // measured as the cell prints, formatted; text only until the column is as wide as a column gets
      if (!isText(cell) || !widest(width)) width = widestNeed([width, cellNeed(cell, format)]);
    }
    return { index, label, format, numeric, width };
  });
}

/** Whether a cell is plain text, `true` and `false` included: it may wrap between its words. */
const isText = (cell: Cell) => typeof cell === "string" || typeof cell === "boolean";

/** What a cell needs as it prints: a number in tabular figures, and a number or a date on one line. */
function cellNeed(cell: Cell, format: ColumnFormat): ColumnNeed {
  const text = format.cell(cell);
  const tabular = typeof cell === "number";
  return textNeed({ text, bold: false, tabular, wraps: isText(cell) });
}

/** The header row, the same in every chunk. */
function header(columns: readonly Column[]): Html {
  const cells = columns.map(({ numeric, label }) =>
    numeric ? markup`<th class="ps-number">${label}</th>` : markup`<th>${label}</th>`,
  );
  return markup`<tr>${cells}</tr>`;
}

/** A column with its text in the total row, "" for none, and whether that is its sum or the label. */
interface TotalColumn extends Column {
  readonly total: string;
  readonly holds?: "sum" | "label";
}

/**
 * A column with `text` in the total row. That row prints in bold, so the column also needs the room
 * of its sum, on one line in tabular figures, or of the label, which wraps between its words.
 */
function withText(column: Column, text: string, holds: "sum" | "label"): TotalColumn {
  const labels = holds === "label";
  const need = textNeed({ text, bold: true, tabular: !labels, wraps: labels });
  return { ...column, total: text, holds, width: widestNeed([column.width, need]) };
}

/**
 * The columns with the total row's label in the first that is not added up; with none, the row has
 * no label. A part of a table whose columns are all added up has it in the first column, whose sum
 * stands in another part.
 */
function labelled(columns: readonly TotalColumn[], total: TableTotal | undefined, part = false) {
  if (total === undefined) return columns;
  const free = columns.findIndex(({ holds }) => holds !== "sum");
  const at = free === -1 && part ? 0 : free;
  return columns.map((column, i) => (i === at ? withText(column, total.label, "label") : column));
}

/** The columns with their sums in the total row. */
const summed = (columns: readonly Column[], sums: Sums | undefined): TotalColumn[] =>
  columns.map((column, i) => {
    const sum = sums?.get(i);
    return sum === undefined
      ? { ...column, total: "" }
      : withText(column, column.format.total(sum), "sum");
  });

function totalRow(columns: readonly TotalColumn[]): Html {
  // the label is text, so its cell aligns left also in a column of numbers
  const tds = columns.map(({ total, holds, numeric }) => td(total, numeric && holds !== "label"));
  return markup`<tr class="ps-table-total">${tds}</tr>`;
}

function bodyRow(cells: readonly Cell[], columns: readonly Column[]): Html {
  const tds = columns.map(({ index, format, numeric }) =>
    td(format.cell(cells[index] ?? null), numeric),
  );
  return markup`<tr>${tds}</tr>`;
}

/** The rows shown as a table of `given`, or of some of those columns in a part. */
function printedTable(
  rows: Selection["rows"],
  given: readonly TotalColumn[],
  total: TableTotal | undefined,
  part = false,
): PrintedTable {
  const columns = labelled(given, total, part);
  const hasLabel = given.some(({ holds }) => holds !== "sum");
  return {
    widths: columns.map(({ width }) => width),
    // made when read: measuring the parts asks for the widths of many, and a heading can be long
    get header() {
      return [header(columns)];
    },
    rowCount: rows.length,
    rows: (start, end) => rows.slice(start, end).map((cells) => bodyRow(cells, columns)),
    get end() {
      return total === undefined ? undefined : [totalRow(columns)];
    },
    part: (shown) => {
      const some = shown.flatMap((i) => given[i] ?? []);
      return printedTable(rows, some, total, hasLabel);
    },
  };
}

export function renderTable(block: TableBlock, context: BlockContext): Html {
  const table = dataOf(block, context);
  const limits = { ...BLOCK_LIMITS, ...context.limits };
  const shown = selectRows(block, table, context.locale);
  if (shown.rows.length > limits.tableRows) {
    const message = `Shows more than ${String(limits.tableRows)} rows, the most a table prints.`;
    // the limit is the field to change where the block sets one; without it, the block is
    const path = block.limit === undefined ? "" : "/limit";
    const ways = ["Set the table's `limit`", "send fewer rows"];
    throw overBlock(message, "tableRows", limits.tableRows, ways, path);
  }
  // before any cell is formatted; the header and the total print too
  checkCells(1 + shown.rows.length + (block.total ? 1 : 0), shown.columns.length, context.budget);
  countTexts(shown, limits);
  const measure = () => {
    // the sums first, so a value no sum can take names the total rather than its column
    const sums = block.total && totals(block, table, shown);
    return summed(columnsOf(block, table, shown, context), sums);
  };
  const columns = context.parts?.once(block, measure) ?? measure();
  return printTable(printedTable(shown.rows, columns, block.total), limits, context);
}
