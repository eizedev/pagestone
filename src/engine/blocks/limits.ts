// The limits of a rendered block and the error a block fails with. A block is rendered from the
// caller's report and data, so what it prints and the HTML it makes are bounded. The report's print
// budget (../budget.ts) bounds what all blocks print together; these limits are a second guard per
// block, set so that one block cannot print more than the budget allows by default. renderPdf
// takes them in its options, filled from the operator's settings (settings/settings.ts).
// DATA_LIMITS (data/limits.ts) bound what is read; these bound what is printed.
import { escapeHtml } from "../html/html.ts";
import { atLimit, type LimitMet } from "../settings/raise.ts";

export interface BlockLimits {
  /**
   * The most rows one table prints, after its own row limit: about as many as the print budget's
   * `printedCells` lets a table of one column print, whose header takes one cell more. A table with more rows fails: Pagestone never
   * prints part of the data as if it were all. 100,000 rows of five columns printed in about 8
   * seconds as 2,300 A4 pages, with a peak of 4.5 GB in Chromium (table/print.ts).
   * A limit of its own, apart from DATA_LIMITS.rows: that one bounds what a reader reads, this one
   * what a table prints, and an operator may set them apart.
   */
  readonly tableRows: number;
  /** The most UTF-8 bytes of HTML one block may make: an image at the default `imageBytes` makes 13.4 MiB. */
  readonly outputBytes: number;
  /**
   * The most columns of values one pivot prints for the items of its column fields, beside its row
   * labels and its subtotal and grand total columns, which do not count. A field on the columns can
   * add a column for each of its values, hundreds of them. The limit bounds what a pivot prints;
   * it does not promise that each number fits on one line: what fits is measured on
   * docs/reference/blocks.md#wide-and-long-pivots. A template's page can raise it:
   * report-landscape to 18, 1.5 times as many on a page 1.5 times as wide (PAGE_BLOCK_LIMITS in
   * templates/section-page.ts).
   */
  readonly pivotValueColumns: number;
  /**
   * The most body rows one pivot prints, its subtotal and total rows included: as many as a table
   * prints (tableRows). A limit of its own, so an operator sets it apart.
   */
  readonly pivotRows: number;
  /**
   * The most cells (rows times columns, headers included) one pivot prints, counted by pivotkit
   * before it builds the grid: as many as the print budget's `printedCells`.
   */
  readonly pivotCells: number;
  /** The most bytes of one image, as the file it is: a photo for print is a few MiB. */
  readonly imageBytes: number;
  /**
   * The most pixels of one image, width times height, read from its file's header before anything
   * decodes it: Chromium holds four bytes per pixel, so 25 million pixels take 100 MB. A full A4
   * page at 300 dpi has under 9 million.
   */
  readonly imagePixels: number;
  /** The most UTF-8 bytes of one SVG drawing, which is parsed in Node.js before it is placed. */
  readonly svgBytes: number;
}

export const BLOCK_LIMITS: BlockLimits = Object.freeze({
  tableRows: 20_000,
  outputBytes: 32 * 1024 * 1024,
  pivotValueColumns: 12,
  pivotRows: 20_000,
  pivotCells: 20_000,
  imageBytes: 10 * 1024 * 1024,
  imagePixels: 25_000_000,
  svgBytes: 2 * 1024 * 1024,
});

/**
 * The block limits an operator set, checked once as printBudget checks the budget: each a limit of
 * BLOCK_LIMITS and a whole number of at least 1, since no limit means "none" at 0. Throws a
 * RangeError naming the setting. Returns a copy of only the limits given, so a template's own
 * limits still apply where the operator set none.
 */
export function checkBlockLimits(given: Partial<BlockLimits> = {}): Partial<BlockLimits> {
  for (const [setting, limit] of Object.entries(given)) {
    if (!Object.hasOwn(BLOCK_LIMITS, setting)) throw new RangeError(`${setting} is no block limit`);
    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw new RangeError(`${setting} must be a whole number of at least 1`);
    }
  }
  return Object.freeze({ ...given });
}

/** The base64 characters of `bytes` bytes, padded: what a file of that size takes in JSON. */
export const base64Length = (bytes: number) => Math.ceil(bytes / 3) * 4;

/** The error of a block over its limit `name`, at `path` in it, with the ways to need less. */
export function overBlock(
  message: string,
  name: keyof BlockLimits,
  limit: number,
  ways: readonly string[],
  path = "",
): BlockError {
  const error = new BlockError("block-too-large", message, path);
  return atLimit(error, { setting: `limits.block.${name}`, limit, ways });
}

/** Fails a block whose HTML, so far, is over the byte limit. */
export function checkOutput(bytes: number, limits: BlockLimits): void {
  if (bytes > limits.outputBytes) {
    const message = `Makes more than ${String(limits.outputBytes)} bytes of HTML.`;
    throw overBlock(message, "outputBytes", limits.outputBytes, ["Show less in the block"]);
  }
}

/** The UTF-8 bytes `text` prints as in HTML. */
export const htmlBytes = (text: string): number => Buffer.byteLength(escapeHtml(text));

/**
 * Fails a block whose `texts` alone make more HTML than the byte limit. For a block that can print
 * one text many times, before it measures them or makes a row: a table may name the same column
 * 200 times, so a small data set could fill the memory before its first rows are counted. Headings
 * need no such count: each stands once in a chunk, which printTable() counts, and withSubtotals()
 * counts the ones a pivot makes longer (pivot/totals.ts).
 */
export function checkTexts(texts: Iterable<string>, limits: BlockLimits): void {
  let bytes = 0;
  for (const text of texts) {
    bytes += htmlBytes(text);
    checkOutput(bytes, limits);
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
  /** An image or drawing is not what the block declares, or holds what a report does not take. */
  | "block-image"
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
 * the block, never a value from the data; a column name and the data set's name only with
 * render.namesInProblems, which renderPdf adds (problem-names.ts).
 */
export class BlockError extends Error {
  readonly code: BlockErrorCode;
  path: string;
  /** For a code of a limit: which one, for the problem's hint. */
  met?: LimitMet;
  /** What to do about it, where its code alone does not say. */
  hint?: string;

  constructor(code: BlockErrorCode, message: string, path = "") {
    super(message);
    this.name = "BlockError";
    this.code = code;
    this.path = path;
  }

  /** Puts `place`, a JSON Pointer to the block, in front of every path the error holds. */
  placeIn(place: string): void {
    this.path = place + this.path;
  }
}
