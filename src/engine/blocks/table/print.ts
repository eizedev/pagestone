// Rows as printed tables, for every block that prints a table (the table and the pivot block). The
// rows print as a series of tables of TABLE_CHUNK_ROWS rows each, the last up to two more, with
// the same column widths and the header repeated: Chromium lays out one table as a whole, and in
// a measurement one table of 50,000 rows failed to print at all, as did one table with a tbody
// per 500 rows. In chunks, 50,000 rows printed in 3.5 seconds and 100,000 in 8, with a peak of
// 3.6 and 4.5 GB in Chromium. A chunk that starts in the middle of a page shows the header there
// once more, with its first rows. A cell never spans rows, so no cell crosses from one chunk into
// the next. Before the first chunk is made, the table's cells count against the report's print
// budget (budget.ts), and each chunk's rows towards its pages.
import type { BudgetCounter } from "../../budget.ts";
import { markup, type Html } from "../../html/html.ts";
import { checkOutput, type BlockLimits } from "../limits.ts";

/**
 * Rows per printed table. Time grows with the rows either way; larger chunks took more memory
 * (50,000 rows: a peak of 3.5 GB at 500, 5.3 GB at 5,000 rows per chunk, in the largest process).
 * @internal exported for its tests
 */
export const TABLE_CHUNK_ROWS = 1000;

/**
 * The rows a table keeps together at its start and at its end, the end rows such as a total among
 * the last: blocks.css keeps the first of every chunk with its header and the last of the last
 * chunk on one page, and a last chunk of fewer rows goes into the one before it, so the end rows
 * stay together across chunks too.
 */
const KEPT_ROWS = 3;

/** Where the chunk from `start` ends: TABLE_CHUNK_ROWS on, or at the last row before a short rest. */
function chunkEnd(start: number, rowCount: number, endRows: number): number {
  const stop = Math.min(start + TABLE_CHUNK_ROWS, rowCount);
  return rowCount - stop + endRows < KEPT_ROWS ? rowCount : stop;
}

/** The width of a column in characters, as its widest text, within these bounds. */
const WIDTH = { least: 4, most: 30 };

/** Whether a column holding text this many characters long is as wide as a column gets. */
export const widest = (characters: number): boolean => characters >= WIDTH.most;

/** The width of a column whose widest text has this many characters. */
export function columnWidth(characters: number): number {
  return Math.min(Math.max(characters, WIDTH.least), WIDTH.most);
}

/** A cell of the body: a number aligns right. */
export function td(text: string, numeric: boolean): Html {
  return numeric ? markup`<td class="ps-number">${text}</td>` : markup`<td>${text}</td>`;
}

/** What a block prints as a table. */
export interface PrintedTable {
  /** The width of each column in characters (columnWidth). */
  readonly widths: readonly number[];
  /** The header rows, each a `<tr>`, the same in every chunk. */
  readonly header: readonly Html[];
  readonly rowCount: number;
  /** The body rows from `start` to before `end`, each a `<tr>`; asked for one chunk at a time. */
  readonly rows: (start: number, end: number) => Html[];
  /** Rows after the last one, such as a total, each a `<tr>`. */
  readonly end?: readonly Html[] | undefined;
}

/** Whether a row prints text, and so a line: a character other than a space after a tag. */
const printsText = (row: Html) => />\s*[^<\s]/.test(row.text);

/**
 * The padding of a cell on both sides, in characters: the padding of `.ps-table td` (blocks.css)
 * over a figure of the body text in the default design, rounded up. The columns share the width
 * with it, so a narrow column keeps the room of its text, which a share of the text alone took
 * from it (#447).
 * @internal exported for its tests
 */
export const CELL_PADDING = 1.5;

function head(widths: readonly number[], header: readonly Html[]): Html {
  const padded = widths.map((width) => width + CELL_PADDING);
  const sum = padded.reduce((all, width) => all + width, 0);
  const cols = padded.map(
    (width) => markup`<col style="width: ${((width / sum) * 100).toFixed(2)}%">`,
  );
  return markup`<colgroup>${cols}</colgroup><thead>${header}</thead>`;
}

/**
 * The cells a table prints, for the print budget: its rows, the header and the end rows included,
 * times its columns. A header repeated at the top of a chunk is not counted: one in 1,000 rows.
 */
function printedCells(table: PrintedTable): number {
  const rows = table.header.length + table.rowCount + (table.end?.length ?? 0);
  return rows * table.widths.length;
}

/**
 * The table in chunks, its cells counted against the report's budget first, and its HTML checked
 * against the byte limit as the chunks are made.
 */
export function printTable(
  table: PrintedTable,
  limits: BlockLimits,
  budget: BudgetCounter | undefined,
): Html {
  budget?.count("printedCells", printedCells(table));
  const top = head(table.widths, table.header);
  const chunks: Html[] = [];
  let bytes = 0;
  const endRows = table.end?.length ?? 0;
  let start = 0;
  // one chunk at least, so a table without rows still shows its header and its end rows
  do {
    const stop = chunkEnd(start, table.rowCount, endRows);
    const body = table.rows(start, stop);
    // rows after the last, such as an invoice's total, may print in another font: not counted
    budget?.rows(body.filter(printsText).length);
    if (stop === table.rowCount) body.push(...(table.end ?? []));
    const printed = markup`<table>${top}<tbody>${body}</tbody></table>`;
    // checked as the chunks are made, so a table over the limit stops early
    bytes += Buffer.byteLength(printed.text);
    checkOutput(bytes, limits);
    chunks.push(printed);
    start = stop;
  } while (start < table.rowCount);
  return markup`<div class="ps-table">${chunks}</div>`;
}
