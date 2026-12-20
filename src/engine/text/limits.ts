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
 * A size as a message says it, in the unit of its limit: in KiB with one decimal and without a
 * trailing ".0", such as 256 or 3072.5, or in bytes for a limit under 1 KiB, so a small limit does
 * not read as 0. A limit rounds down and a counted size up, so a size over its limit never reads
 * as the limit itself.
 */
function size(bytes: number, limit: number, round: (tenths: number) => number): string {
  if (limit < 1024) return `${String(bytes)} bytes`;
  return `${String(round((bytes / 1024) * 10) / 10)} KiB`;
}

/** A limit and what was counted against it, each as size() says it. */
const sizes = (limit: number, counted = limit) => ({
  limit: size(limit, limit, Math.floor),
  counted: size(counted, limit, Math.ceil),
});

/**
 * What each limit counts, as a message says it: the limit, and what was counted where the check
 * knows it. Sizes are in KiB, as the settings' docs give them (size()).
 */
const SAYS: Readonly<Record<TextLimitCode, (limit: number, counted?: number) => string>> = {
  "text-source-too-large": (limit, counted) => {
    const say = sizes(limit, counted);
    return counted === undefined
      ? `The text has more Markdown or HTML than its limit of ${say.limit}.`
      : `The text has ${say.counted} of Markdown or HTML; the limit is ${say.limit}.`;
  },
  "text-output-too-large": (limit, counted) => {
    const say = sizes(limit, counted);
    return counted === undefined
      ? `The text makes more HTML than its limit of ${say.limit}.`
      : `The text makes ${say.counted} of HTML; the limit is ${say.limit}.`;
  },
  "text-table-too-large": (limit) =>
    `The tables of the text have more cells than the limit of ${String(limit)}.`,
  "text-nesting-too-deep": (limit) =>
    `The text nests its elements deeper than the limit of ${String(limit)} levels.`,
};

/**
 * A text block over one of its limits. The job fails with it; nothing of the block is printed.
 * Its message says what was over which limit, in KiB for a size, and what to do: the action of
 * its code (codes/), which names the setting. The problem it becomes carries no hint of its own,
 * as a ReportTooLargeError's does not, so the action is part of the message. `path` points into
 * the block at its content, as a BlockError's does; renderDocument puts the block's place in the
 * report in front of it.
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
