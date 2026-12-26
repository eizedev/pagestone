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
import { warning, type RenderWarning } from "../../warnings.ts";
import type { BlockContext } from "../context.ts";
import { checkOutput, type BlockLimits } from "../limits.ts";
import { DEFAULT_ROOM, type BlockRoom } from "../room.ts";
import { FIGURE_EM, type ColumnNeed } from "./measure.ts";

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

/** The width of a column in figures (measure.ts), as its text needs, within these bounds. */
const WIDTH = { least: 4, most: 30 };

/**
 * Whether a column that needs this much is as wide as a column gets, so more plain text changes
 * nothing. A number or a date is still measured: narrowColumns() warns by the longest.
 */
export const widest = (need: ColumnNeed): boolean => need.least >= WIDTH.most;

/** `need` within the bounds of a column, its least no more than its most. */
function bounded(need: ColumnNeed): Pick<ColumnNeed, "least" | "most"> {
  const within = (figures: number) => Math.min(Math.max(figures, WIDTH.least), WIDTH.most);
  const most = within(need.most);
  return { least: Math.min(within(need.least), most), most };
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
}

/** Whether a row prints text, and so a line: a character other than a space after a tag. */
const printsText = (row: Html) => />\s*[^<\s]/.test(row.text);

/**
 * The width of each column in figures, from what its text needs and the room of the block. Every
 * column gets its `most` where all of them fit; else every column its `least`, and the room left
 * shared out by what each needs beyond it, so a number, a date or a word never breaks while plain
 * text can wrap instead. Only where the `least` of all do not fit, every column is short of it, in
 * proportion. The padding of the cells (`.ps-table td` in blocks.css) counts against the room, so
 * a narrow column keeps the room of its text, which a share of the text alone took from it (#447).
 * The figures are measured at the body's size (`font.size.body`), which a table prints at; a text in
 * another size comes scaled to it (`scale` in measure.ts).
 */
function widthsIn(
  needs: readonly ColumnNeed[],
  room: BlockRoom,
): { widths: number[]; padding: number } {
  const figure = FIGURE_EM * room.textSize;
  const padding = (2 * room.cellPadding) / figure;
  const across = room.width / figure - padding * needs.length;
  const bounds = needs.map(bounded);
  const most = bounds.reduce((sum, { most }) => sum + most, 0);
  const least = bounds.reduce((sum, { least }) => sum + least, 0);
  if (most <= across || least >= most) return { widths: bounds.map((b) => b.most), padding };
  if (least >= across) return { widths: bounds.map((b) => b.least), padding };
  const share = (across - least) / (most - least);
  return { widths: bounds.map((b) => b.least + (b.most - b.least) * share), padding };
}

/** The share of the room each column prints at, its padding included: together they are 1. */
function sharesIn(needs: readonly ColumnNeed[], room: BlockRoom): number[] {
  const { widths, padding } = widthsIn(needs, room);
  const sum = widths.reduce((all, width) => all + width + padding, 0);
  return widths.map((width) => (width + padding) / sum);
}

/** What a column may lack before its number counts as broken, in points: the rounding of a share. */
const ROUNDING_PT = 0.1;

/** How many columns print narrower than the longest number or date in them needs. */
function narrowColumns(needs: readonly ColumnNeed[], room: BlockRoom): number {
  const shares = sharesIn(needs, room);
  return needs.filter(({ whole }, i) => {
    const text = (shares[i] ?? 0) * room.width - 2 * room.cellPadding;
    return whole * FIGURE_EM * room.textSize > text + ROUNDING_PT;
  }).length;
}

/**
 * The warning for a table whose numbers or dates may break in `room`, or undefined: also where the
 * room is a guess.
 */
function narrowWarning(needs: readonly ColumnNeed[], room: BlockRoom): RenderWarning | undefined {
  const narrow = room.guessed === true ? 0 : narrowColumns(needs, room);
  if (narrow === 0) return undefined;
  const { turned } = room;
  const landscape = turned !== undefined && narrowColumns(needs, { ...room, width: turned }) === 0;
  const columns =
    narrow === 1
      ? "1 column is narrower than its"
      : `${String(narrow)} columns are narrower than their`;
  return warning(
    "table-too-wide",
    `The table needs more width than it has: ${columns} longest number or date, which may break across lines` +
      (landscape ? "; a landscape page would hold it." : "."),
  );
}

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
 * The table in chunks, its cells counted against the report's budget first, and its HTML checked
 * against the byte limit as the chunks are made. A table whose numbers or dates have less room than
 * they need warns.
 */
export function printTable(
  table: PrintedTable,
  limits: BlockLimits,
  { budget, room = DEFAULT_ROOM, warn }: Pick<BlockContext, "budget" | "room" | "warn">,
): Html {
  const endRows = table.end?.length ?? 0;
  // a header repeated at the top of a chunk is not counted: one in 1,000 rows
  const rows = table.header.length + table.rowCount + endRows;
  budget?.count("printedCells", rows * table.widths.length);
  const narrow = narrowWarning(table.widths, room);
  if (narrow !== undefined) warn?.(narrow);
  const top = head(table.widths, room, table.header);
  const chunks: Html[] = [];
  let bytes = 0;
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
