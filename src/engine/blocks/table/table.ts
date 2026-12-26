// A table block as HTML: the rows a block selects, in its columns and formats, printed in chunks
// (print.ts).
import type { Cell, Table } from "../../data/table.ts";
import { markup, type Html } from "../../html/html.ts";
import type { TableBlock } from "../../schema/types.ts";
import { dataOf, type BlockContext } from "../context.ts";
import { BLOCK_LIMITS, overBlock } from "../limits.ts";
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

/** A column with its text in the total row, "" for none, and whether that is the row's label. */
interface TotalColumn extends Column {
  readonly total: string;
  readonly labels: boolean;
}

/**
 * The columns with their texts in the total row. That row prints in bold, so each column also
 * needs the room of its sum, on one line in tabular figures, or of the label, which wraps between
 * its words.
 */
function withTotal(
  columns: readonly Column[],
  total: TableTotal | undefined,
  sums: Sums | undefined,
): TotalColumn[] {
  // the label stands in the first column that is not added up; with none, the row has no label
  const at = total === undefined ? -1 : columns.findIndex((_, i) => sums?.has(i) !== true);
  return columns.map((column, i) => {
    const labels = i === at;
    const sum = sums?.get(i);
    const text = labels ? (total?.label ?? "") : sum === undefined ? "" : column.format.total(sum);
    if (text === "") return { ...column, total: text, labels };
    const need = textNeed({ text, bold: true, tabular: !labels, wraps: labels });
    return { ...column, total: text, labels, width: widestNeed([column.width, need]) };
  });
}

function totalRow(columns: readonly TotalColumn[]): Html {
  // the label is text, so its cell aligns left also in a column of numbers
  const tds = columns.map(({ total, labels, numeric }) => td(total, numeric && !labels));
  return markup`<tr class="ps-table-total">${tds}</tr>`;
}

function bodyRow(cells: readonly Cell[], columns: readonly Column[]): Html {
  const tds = columns.map(({ index, format, numeric }) =>
    td(format.cell(cells[index] ?? null), numeric),
  );
  return markup`<tr>${tds}</tr>`;
}

/** The rows shown as a table of `columns`, or of some of them in a part. */
function printedTable(
  rows: Selection["rows"],
  columns: readonly TotalColumn[],
  hasTotal: boolean,
): PrintedTable {
  return {
    widths: columns.map(({ width }) => width),
    header: [header(columns)],
    rowCount: rows.length,
    rows: (start, end) => rows.slice(start, end).map((cells) => bodyRow(cells, columns)),
    end: hasTotal ? [totalRow(columns)] : undefined,
    part: (shown) => {
      const some = columns.filter((_, i) => shown.includes(i));
      return printedTable(rows, some, hasTotal);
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
  // the sums first, so a value no sum can take names the total rather than its column
  const sums = block.total && totals(block, table, shown);
  const columns = withTotal(columnsOf(block, table, shown, context), block.total, sums);
  return printTable(printedTable(shown.rows, columns, block.total !== undefined), limits, context);
}
