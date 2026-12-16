// The limits of a rendered block and the error a block fails with. A block is rendered from the
// caller's report and data, so what it prints and the HTML it makes are bounded. The server's
// configuration (#30) will make the limits settings; until then these are the values every render
// uses. DATA_LIMITS (data/limits.ts) bound what is read; these bound what is printed.

export interface BlockLimits {
  /**
   * The most rows one table prints, after its own row limit. 100,000 rows of five columns print in
   * about 8 seconds as 2,300 A4 pages (measured in chunks of TABLE_CHUNK_ROWS, table/print.ts).
   * A table with more rows fails: Pagestone never prints part of the data as if it were all.
   * Equal to DATA_LIMITS.rows by default, but a limit of its own on purpose: that one bounds what a
   * reader reads, this one what a table prints, and an operator may set them apart (#30).
   */
  readonly tableRows: number;
  /** The most UTF-8 bytes of HTML one block may make: 100,000 table rows make about 15 MiB. */
  readonly outputBytes: number;
  /**
   * The most columns one pivot prints, its row labels included. A field on the columns can add a
   * column for each of its values, hundreds of them. Measured with the default template on A4: 12
   * columns of five-digit numbers already break each number over two lines, and 28 columns break
   * them digit by digit. 20 leave room for short numbers and a wider page.
   */
  readonly pivotColumns: number;
  /**
   * The most body rows one pivot prints, its subtotal and total rows included: as many as a table
   * prints (tableRows), measured the same way. A limit of its own, so an operator sets it apart.
   */
  readonly pivotRows: number;
  /**
   * The most cells (rows times columns, headers included) one pivot prints, counted by pivotkit
   * before it builds the grid: as many as the measured table of 100,000 rows of five columns.
   */
  readonly pivotCells: number;
}

export const BLOCK_LIMITS: BlockLimits = Object.freeze({
  tableRows: 100_000,
  outputBytes: 32 * 1024 * 1024,
  pivotColumns: 20,
  pivotRows: 100_000,
  pivotCells: 500_000,
});

/** Fails a block whose HTML, so far, is over the byte limit. */
export function checkOutput(bytes: number, limits: BlockLimits): void {
  if (bytes > limits.outputBytes) {
    throw new BlockError(
      "block-too-large",
      `Makes more than ${String(limits.outputBytes)} bytes of HTML.`,
    );
  }
}

/** Why a block could not be rendered. */
export type BlockErrorCode =
  /** The block names a data set the request does not have. */
  | "block-data-missing"
  /** The block names a column its data set does not have. */
  | "block-column-missing"
  /** A value cannot be shown as the block asks, such as text in a total column. */
  | "block-value"
  /** A format the block gives cannot be used, such as an unknown currency. */
  | "block-format"
  /** The block is over one of BLOCK_LIMITS, or over a limit of pivotkit's. */
  | "block-too-large"
  /** A pivot's view has an issue pivotkit reports as an error (PivotViewError lists them). */
  | "block-view"
  /** A pivot's data set has column names that differ only in case. */
  | "block-column-case";

/**
 * A block that cannot be rendered. `path` points into the block (JSON Pointer, "" for the block
 * itself), so a report can name the field; renderDocument puts the block's place in the report in
 * front of it, on the same error, so a subclass keeps what it carries. The message names fields of
 * the block, never a value or a column name from the data.
 */
export class BlockError extends Error {
  readonly code: BlockErrorCode;
  path: string;

  constructor(code: BlockErrorCode, message: string, path = "") {
    super(message);
    this.name = "BlockError";
    this.code = code;
    this.path = path;
  }
}
