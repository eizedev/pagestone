// The limits of a text block, with the reason for each. A caller's text is untrusted: these keep one
// block from taking the time or memory of the whole job. The server's configuration (#30) will make
// them settings; until then these are the values every render uses.

/** The limits one text block is checked against. */
export interface TextLimits {
  /**
   * The most UTF-8 bytes of Markdown or HTML a block may hold: a long chapter of documentation is
   * well under it, and every later step costs time in proportion to it.
   */
  readonly sourceBytes: number;
  /**
   * The most UTF-8 bytes of HTML a block may become. Markdown can be much larger as HTML than as
   * source: a link reference is written once and used many times.
   */
  readonly outputBytes: number;
  /**
   * The most cells the Markdown tables of one block may have. A table row with fewer cells than
   * its header is filled up to the header's width, so a short source can describe a huge table.
   */
  readonly tableCells: number;
  /**
   * The deepest nesting of elements an HTML fragment may have. No printed text needs more, and the
   * limit keeps the time sanitising takes in proportion to the size of the fragment.
   */
  readonly nestingDepth: number;
}

export const TEXT_LIMITS: TextLimits = Object.freeze({
  sourceBytes: 256 * 1024,
  outputBytes: 1024 * 1024,
  tableCells: 100_000,
  nestingDepth: 100,
});

/** Which limit a text block broke. */
export type TextLimitCode =
  | "text-source-too-large"
  | "text-output-too-large"
  | "text-table-too-large"
  | "text-nesting-too-deep";

/** A text block over one of its limits. The job fails with it; nothing of the block is printed. */
export class TextLimitError extends Error {
  readonly code: TextLimitCode;
  readonly limit: number;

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
