// Rows as printed tables, for every block that prints a table (the table, pivot and line items
// blocks). The rows print as a series of tables of TABLE_CHUNK_ROWS rows each, the last up to two
// more, with the same column widths and the header repeated: Chromium lays out one table as a
// whole, and in a measurement one table of 50,000 rows failed to print at all, as did one table
// with a tbody per 500 rows. In chunks, 50,000 rows printed in 3.5 seconds and 100,000 in 8, with
// a peak of 3.6 and 4.5 GB in Chromium. A chunk that starts in the middle of a page shows the
// header there once more, with its first rows. A cell never spans rows, so no cell crosses from one
// chunk into the next. Before the first chunk is made, the table's cells count against the report's
// print budget (budget.ts), and each chunk's rows towards its pages.
import { markup, type Html } from "../../html/html.ts";
import type { BlockContext } from "../context.ts";
import { checkOutput, type BlockLimits } from "../limits.ts";
import { DEFAULT_ROOM, type BlockRoom } from "../room.ts";
import { fitTable, type TableFit } from "./fit.ts";
import type { ColumnNeed } from "./measure.ts";
import { sharesIn } from "./widths.ts";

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

/** A cell of the body: a number aligns right. */
export function td(text: string, numeric: boolean): Html {
  return numeric ? markup`<td class="ps-number">${text}</td>` : markup`<td>${text}</td>`;
}

/** What a block prints as a table. */
export interface PrintedTable {
  /** What each column's text needs (measure.ts). */
  readonly widths: readonly ColumnNeed[];
  /** The header rows, each a `<tr>`, the same in every chunk. */
  readonly header: readonly Html[];
  readonly rowCount: number;
  /** The body rows from `start` to before `end`, each a `<tr>`; asked for one chunk at a time. */
  readonly rows: (start: number, end: number) => Html[];
  /** Rows after the last one, such as a total, each a `<tr>`. */
  readonly end?: readonly Html[] | undefined;
  /**
   * The table with only the columns at these positions, for a block whose columns may print in
   * parts (fit.ts). Without it, the columns always stand side by side.
   */
  readonly part?: (columns: readonly number[]) => PrintedTable;
}

/** Whether a row prints text, and so a line: a character other than a space after a tag. */
const printsText = (row: Html) => />\s*[^<\s]/.test(row.text);

function head(needs: readonly ColumnNeed[], room: BlockRoom, header: readonly Html[]): Html {
  const cols = sharesIn(needs, room).map(
    (share) => markup`<col style="width: ${(share * 100).toFixed(2)}%">`,
  );
  return markup`<colgroup>${cols}</colgroup><thead>${header}</thead>`;
}

/**
 * Throws the error of a table over the print budget, as printTable() would, and counts nothing for
 * one that fits. For a block that formats and measures each cell before it can print. `rows` are
 * the header and the end rows too.
 */
export function checkCells(rows: number, columns: number, budget: BlockContext["budget"]): void {
  const cells = rows * columns;
  if (budget !== undefined && cells > budget.room("printedCells")) {
    budget.count("printedCells", cells);
  }
}

/**
 * The cells of a table in the parts of `fit`, its header and end rows too. The first column counts
 * in each part. A header repeated at the top of a chunk is not counted: one in 1,000 rows.
 */
function cellsIn({ header, rowCount, end }: PrintedTable, { parts }: TableFit): number {
  const rows = header.length + rowCount + (end?.length ?? 0);
  return rows * parts.reduce((sum, part) => sum + part.length, 0);
}

/**
 * How many times the rows of all parts must fit the pages left before a table prints in parts. The
 * count of rows is a floor, one line each (budget.ts); names over four lines, with the headers and
 * the gaps between the parts, print up to about three times as high.
 */
const SPARE_PAGES = 3;

/**
 * Whether a table may print in the parts of a fit: the print budget holds the first column and the
 * rows of every part, with room to spare. Otherwise it prints as a whole, so a report that prints
 * does not fail for its parts.
 */
const holdsParts =
  (table: PrintedTable, { budget, room = DEFAULT_ROOM }: Pick<BlockContext, "budget" | "room">) =>
  (fit: TableFit): boolean =>
    budget === undefined ||
    (cellsIn(table, fit) <= budget.room("printedCells") &&
      budget.hasRoomForRows(
        SPARE_PAGES * fit.parts.length * table.rowCount,
        room.textSize - fit.textSize,
      ));

/**
 * The chunks of a table at the text size of `room`, one at least, so a table without rows still
 * shows its header and its end rows. `made` gets each as it is made, with its rows that print text,
 * so a table over a limit stops early.
 */
function chunksOf(table: PrintedTable, room: BlockRoom, made: (chunk: Html, rows: number) => void) {
  const top = head(table.widths, room, table.header);
  const chunks: Html[] = [];
  let start = 0;
  do {
    const stop = chunkEnd(start, table.rowCount, table.end?.length ?? 0);
    const body = table.rows(start, stop);
    // rows after the last, such as an invoice's total, may print in another font: not counted
    const lines = body.filter(printsText).length;
    if (stop === table.rowCount) body.push(...(table.end ?? []));
    const chunk = markup`<table>${top}<tbody>${body}</tbody></table>`;
    made(chunk, lines);
    chunks.push(chunk);
    start = stop;
  } while (start < table.rowCount);
  return chunks;
}

/**
 * The table in chunks, its cells counted against the report's budget first, and its HTML checked
 * against the byte limit as the chunks are made. A table too wide for its room prints in smaller
 * text or in parts, with a warning where fit.ts gives one.
 */
export function printTable(
  table: PrintedTable,
  limits: BlockLimits,
  context: Pick<BlockContext, "budget" | "room" | "warn">,
): Html {
  const { budget, room = DEFAULT_ROOM, warn } = context;
  const { part } = table;
  const fit = fitTable(table.widths, room, part && holdsParts(table, context), warn);
  const parts =
    part === undefined || fit.parts.length === 1 ? [table] : fit.parts.map((one) => part(one));
  // every part counts before the first is made
  budget?.count("printedCells", cellsIn(table, fit));
  const smaller = room.textSize - fit.textSize;
  let bytes = 0;
  const made = (chunk: Html, rows: number) => {
    budget?.rows(rows, smaller);
    bytes += Buffer.byteLength(chunk.text);
    checkOutput(bytes, limits);
  };
  const attributes =
    smaller > 0
      ? markup`class="ps-table ps-table-small" style="font-size: ${String(fit.textSize)}pt"`
      : markup`class="ps-table"`;
  const printed = parts.map((one) => {
    const chunks = chunksOf(one, { ...room, textSize: fit.textSize }, made);
    return markup`<div ${attributes}>${chunks}</div>`;
  });
  return markup`${printed}`;
}
