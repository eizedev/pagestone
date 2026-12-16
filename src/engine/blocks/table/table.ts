// A table block as HTML. The rows print as a series of tables of TABLE_CHUNK_ROWS rows each, with
// the same column widths and the header repeated: Chromium lays out one table as a whole, and in a
// measurement one table of 50,000 rows failed to print at all, as did one table with a tbody per
// 500 rows. In chunks, 50,000 rows printed in 3.5 seconds and 100,000 in 8, with a peak of 3.6
// and 4.5 GB in Chromium. A chunk that starts in the middle of a page shows the header there once
// more.
import type { Cell, Table } from "../../data/table.ts";
import { markup, type Html } from "../../html/html.ts";
import type { TableBlock } from "../../schema/types.ts";
import type { BlockContext } from "../context.ts";
import { BLOCK_LIMITS, BlockError, checkOutput } from "../limits.ts";
import { columnFormat, type ColumnFormat } from "./cells.ts";
import { selectRows, type Selection } from "./rows.ts";
import { totals, type Sums } from "./total.ts";

type TableTotal = NonNullable<TableBlock["total"]>;

/**
 * Rows per printed table. Time grows with the rows either way; larger chunks took more memory
 * (50,000 rows: a peak of 3.5 GB at 500, 5.3 GB at 5,000 rows per chunk, in the largest process).
 */
export const TABLE_CHUNK_ROWS = 1000;

/** The width of a column in characters, as its widest text, within these bounds. */
const WIDTH = { least: 4, most: 30 };

interface Column {
  label: string;
  format: ColumnFormat;
  /** Holds numbers only, so it aligns right. */
  numeric: boolean;
  width: number;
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
    let width = label.length;
    for (const row of shown.rows) {
      const cell = row[index] ?? null;
      if (cell !== null && typeof cell !== "number") numeric = false;
      // the width is measured on the raw value: formatting every cell twice costs more than it tells
      if (width < WIDTH.most) width = Math.max(width, rawLength(cell));
    }
    return { label, format, numeric, width: Math.min(Math.max(width, WIDTH.least), WIDTH.most) };
  });
}

/** About as many characters as the value shows: a date as its ISO form. */
function rawLength(cell: Cell): number {
  if (cell === null) return 0;
  return typeof cell === "object" ? (cell.kind === "date" ? 10 : 16) : String(cell).length;
}

/** The column widths and the header, the same in every chunk. */
function head(columns: readonly Column[]): Html {
  const sum = columns.reduce((all, column) => all + column.width, 0);
  const widths = columns.map((column) => ((column.width / sum) * 100).toFixed(2));
  const cols = widths.map((width) => markup`<col style="width: ${width}%">`);
  const cells = columns.map(({ numeric, label }) =>
    numeric ? markup`<th class="ps-number">${label}</th>` : markup`<th>${label}</th>`,
  );
  return markup`<colgroup>${cols}</colgroup><thead><tr>${cells}</tr></thead>`;
}

function row(cells: readonly string[], columns: readonly Column[]): Html[] {
  return cells.map((text, i) =>
    columns[i]?.numeric === true
      ? markup`<td class="ps-number">${text}</td>`
      : markup`<td>${text}</td>`,
  );
}

function totalRow(total: TableTotal, sums: Sums, columns: readonly Column[]): Html {
  // the label stands in the first column that is not added up; with none, the row has no label
  const at = columns.findIndex((_, i) => !sums.has(i));
  const cells = columns.map((column, i) => {
    const sum = sums.get(i);
    return sum === undefined ? (i === at ? total.label : "") : column.format.total(sum);
  });
  // the label is text, so its cell aligns left also in a column of numbers
  const tds = row(cells, columns).map((td, i) => (i === at ? markup`<td>${total.label}</td>` : td));
  return markup`<tr class="ps-table-total">${tds}</tr>`;
}

/** The rows from `start` as one printed table, the total row after the last one. */
function chunk(start: number, shown: Selection, columns: readonly Column[], end?: Html): Html {
  const body = shown.rows.slice(start, start + TABLE_CHUNK_ROWS).map((cells) => {
    const texts = shown.columns.map(
      (index, i) => columns[i]?.format.cell(cells[index] ?? null) ?? "",
    );
    return markup`<tr>${row(texts, columns)}</tr>`;
  });
  if (end !== undefined) body.push(end);
  return markup`<table>${head(columns)}<tbody>${body}</tbody></table>`;
}

/** The data set a block names, or a BlockError. */
function dataOf(block: TableBlock, context: BlockContext): Table {
  const table = context.data(block.data);
  if (table === undefined) {
    throw new BlockError(
      "block-data-missing",
      "Names a data set the request does not have.",
      "/data",
    );
  }
  return table;
}

export function renderTable(block: TableBlock, context: BlockContext): Html {
  const table = dataOf(block, context);
  const limits = { ...BLOCK_LIMITS, ...context.limits };
  const shown = selectRows(block, table, context.locale);
  if (shown.rows.length > limits.tableRows) {
    const message = `Shows more than ${String(limits.tableRows)} rows, the most a table prints. Set a limit or send fewer rows.`;
    throw new BlockError("block-too-large", message, "/limit");
  }
  const columns = columnsOf(block, table, shown, context);
  const end = block.total && totalRow(block.total, totals(block, table, shown), columns);
  const chunks: Html[] = [];
  let bytes = 0;
  // one chunk at least, so a table without rows still shows its header and its total
  for (let start = 0; start === 0 || start < shown.rows.length; start += TABLE_CHUNK_ROWS) {
    const last = start + TABLE_CHUNK_ROWS >= shown.rows.length;
    const printed = chunk(start, shown, columns, last ? end : undefined);
    // checked as the chunks are made, so a table over the limit stops early
    bytes += Buffer.byteLength(printed.text);
    checkOutput(bytes, limits);
    chunks.push(printed);
  }
  return markup`<div class="ps-table">${chunks}</div>`;
}
