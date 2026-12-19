// The limits of a text block, with the reason for each. A caller's text is untrusted: these keep one
// block from taking the time or memory of the whole job. These are the defaults; the operator sets
// them (limits.text.*, settings/settings.ts), never a caller, and docs/concepts/text.md says what
// raising them costs.

/** The limits one text block is checked against. */
export interface TextLimits {
  /**
   * The most UTF-8 bytes of Markdown or HTML a block may hold: a long chapter of documentation is
   * well under it, and every later step costs time in proportion to it.
   */
  readonly sourceBytes: number;
  /**
   * The most UTF-8 bytes of HTML a block may become. HTML can grow far beyond its source: a
   * Markdown link reference is written once and used many times, and the HTML parser repeats
   * formatting elements left open.
   */
  readonly outputBytes: number;
  /**
   * The most cells the tables of one block may have, in Markdown or HTML: as many as the report's
   * print budget allows (../budget.ts). A Markdown table row with fewer cells than its header is
   * filled up to the header's width, so a short source can describe a huge table.
   */
  readonly tableCells: number;
  /**
   * The deepest nesting of elements an HTML fragment may have. No printed text needs more, and deep
   * nesting makes sanitising slow. Elements left open count as nested.
   */
  readonly nestingDepth: number;
}

export const TEXT_LIMITS: TextLimits = Object.freeze({
  sourceBytes: 256 * 1024,
  outputBytes: 1024 * 1024,
  tableCells: 20_000,
  nestingDepth: 100,
});

/** Which limit a text block broke. */
export type TextLimitCode =
  | "text-source-too-large"
  | "text-output-too-large"
  | "text-table-too-large"
  | "text-nesting-too-deep";

/**
 * A text block over one of its limits. The job fails with it; nothing of the block is printed.
 * `path` points into the block at its content, as a BlockError's does; renderDocument puts the
 * block's place in the report in front of it.
 */
export class TextLimitError extends Error {
  readonly code: TextLimitCode;
  readonly limit: number;
  path = "/content";

  constructor(code: TextLimitCode, limit: number) {
    super(`${code}: the limit is ${String(limit)}`);
    this.name = "TextLimitError";
    this.code = code;
    this.limit = limit;
  }
}

/** The size of a text in UTF-8 bytes, as the limits count it. */
export function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, "utf8");
}
