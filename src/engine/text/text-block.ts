// A text block: Markdown or an HTML fragment from a caller, printed in the report's design. Both
// formats take the same path: Markdown becomes HTML without raw HTML, and every HTML is sanitised.
// A whole HTML page with its own styles is a template, not a text block.
import type { BudgetCounter } from "../budget.ts";
import { TEXT_LIMITS, TextLimitError, utf8Bytes, type TextLimits } from "./limits.ts";
import type { Warn } from "../warnings.ts";
import type { FilledValues } from "../values/fill.ts";
import { droppedWarning } from "./dropped.ts";
import { fillHtml } from "./fill.ts";
import { markdownToHtml } from "./markdown.ts";
import { sanitiseHtml } from "./sanitise.ts";

/** How a text block's content is written. It is given, never guessed from the content. */
export type TextFormat = "markdown" | "html";

/** A block of text in a report. */
export interface TextBlock {
  readonly type: "text";
  readonly format: TextFormat;
  readonly content: string;
}

export interface TextBlockOptions {
  /** Limits to use instead of the defaults in TEXT_LIMITS. */
  readonly limits?: Partial<TextLimits> | undefined;
  /**
   * The report's print budget, which the block's elements, bytes and table cells count against
   * (budget.ts).
   */
  readonly budget?: BudgetCounter | undefined;
  /** The report's named values, filled in after the text is sanitised (fill.ts). */
  readonly values?: FilledValues | undefined;
  /** What takes the block's warning text-content-dropped, at `/content`. Without it, none warns. */
  readonly warn?: Warn | undefined;
}

/**
 * The sanitised HTML of a text block, ready for a template to place as a value. What sanitising
 * left out, such as a link's address or an image, is the warning text-content-dropped. Throws a
 * TextLimitError when the block is over one of its limits, and a ReportTooLargeError when its
 * elements, bytes or table cells take the report over its print budget.
 */
export function renderTextBlock(block: TextBlock, options: TextBlockOptions = {}): string {
  const limits: TextLimits = { ...TEXT_LIMITS, ...options.limits };
  const source = utf8Bytes(block.content);
  if (source > limits.sourceBytes) {
    throw new TextLimitError("text-source-too-large", limits.sourceBytes, source);
  }
  const { html, images } =
    block.format === "markdown"
      ? markdownToHtml(block.content, limits, options.values !== undefined)
      : { html: block.content, images: 0 };
  // the sanitiser checks the tree it will build against the limits before it builds it
  const { html: clean, tableCells, elements, dropped } = sanitiseHtml(html, limits);
  options.budget?.count("printedCells", tableCells);
  options.budget?.count("totalTextElements", elements);
  const cleanBytes = utf8Bytes(clean);
  const filled =
    options.values === undefined
      ? { html: clean, links: 0, bytes: cleanBytes }
      : fillHtml(clean, options.values, limits.outputBytes);
  // what was read counts, also where the values made less of it than the placeholders took
  const bytes = Math.max(cleanBytes, filled.bytes);
  if (bytes > limits.outputBytes) {
    throw new TextLimitError("text-output-too-large", limits.outputBytes, bytes);
  }
  options.budget?.count("totalTextBytes", bytes);
  // only in a report with values do double braces stand for one
  const braced = options.values === undefined ? 0 : dropped.bracedLinks;
  const left = droppedWarning({
    ...dropped,
    images: dropped.images + images,
    links: dropped.links - braced,
    valueLinks: filled.links + braced,
  });
  if (left !== undefined) options.warn?.(left);
  return filled.html;
}
