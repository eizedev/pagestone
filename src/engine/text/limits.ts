// The limits of a text block, with the reason for each. A caller's text is untrusted: these keep one
// block from taking the time or memory of the whole job. These are the defaults; the operator sets
// them (limits.text.*, settings/settings.ts), never a caller, and docs/concepts/text.md says what
// raising them costs.
import { CODES } from "../codes/index.ts";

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
 * A size in KiB with one decimal, rounded `up` or down, without a trailing ".0": 256, 3072.5.
 * Below 1 KiB it stays in bytes, so a small limit does not read as 0.
 */
function kib(bytes: number, up: boolean): string {
  if (bytes < 1024) return `${String(bytes)} bytes`;
  const tenths = (up ? Math.ceil : Math.floor)((bytes / 1024) * 10);
  return `${String(tenths / 10)} KiB`;
}

/**
 * What each limit counts, as a message says it: the limit, and what was counted where the check
 * knows it. Sizes are in KiB, so a limit reads as the setting's docs give it.
 */
const SAYS: Readonly<Record<TextLimitCode, (limit: number, counted?: number) => string>> = {
  "text-source-too-large": (limit, counted) =>
    counted === undefined
      ? `The text has more Markdown or HTML than its limit of ${kib(limit, false)}.`
      : `The text has ${kib(counted, true)} of Markdown or HTML; the limit is ${kib(limit, false)}.`,
  "text-output-too-large": (limit, counted) =>
    counted === undefined
      ? `The text makes more HTML than its limit of ${kib(limit, false)}.`
      : `The text makes ${kib(counted, true)} of HTML; the limit is ${kib(limit, false)}.`,
  "text-table-too-large": (limit) =>
    `The tables of the text have more than ${String(limit)} cells, the limit.`,
  "text-nesting-too-deep": (limit) =>
    `The text nests its elements more than ${String(limit)} levels deep, the limit.`,
};

/**
 * A text block over one of its limits. The job fails with it; nothing of the block is printed.
 * Its message says what was over which limit, in KiB for a size, and what to do: the action of
 * its code (codes/), which names the setting. `path` points into the block at its content, as a
 * BlockError's does; renderDocument puts the block's place in the report in front of it.
 */
export class TextLimitError extends Error {
  readonly code: TextLimitCode;
  readonly limit: number;
  path = "/content";

  /** `counted` is what the check counted, where it knows it, such as the source's bytes. */
  constructor(code: TextLimitCode, limit: number, counted?: number) {
    super(`${SAYS[code](limit, counted)} ${CODES[code].action}`);
    this.name = "TextLimitError";
    this.code = code;
    this.limit = limit;
  }
}

/** The size of a text in UTF-8 bytes, as the limits count it. */
export function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, "utf8");
}
