// A text block: Markdown or an HTML fragment from a caller, printed in the report's design. Both
// formats take the same path: Markdown becomes HTML without raw HTML, and every HTML is sanitised.
// A whole HTML page with its own styles is a template, not a text block.
import type { BudgetCounter } from "../budget.ts";
import { TEXT_LIMITS, TextLimitError, utf8Bytes, type TextLimits } from "./limits.ts";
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
}

/**
 * The sanitised HTML of a text block, ready for a template to place as a value. Throws a
 * TextLimitError when the block is over one of its limits, and a ReportTooLargeError when its
 * elements, bytes or table cells take the report over its print budget.
 */
export function renderTextBlock(block: TextBlock, options: TextBlockOptions = {}): string {
  const limits: TextLimits = { ...TEXT_LIMITS, ...options.limits };
  if (utf8Bytes(block.content) > limits.sourceBytes) {
    throw new TextLimitError("text-source-too-large", limits.sourceBytes);
  }
  const html = block.format === "markdown" ? markdownToHtml(block.content, limits) : block.content;
  // the sanitiser checks the tree it will build against the limits before it builds it
  const { html: clean, tableCells, elements } = sanitiseHtml(html, limits);
  const bytes = utf8Bytes(clean);
  if (bytes > limits.outputBytes) {
    throw new TextLimitError("text-output-too-large", limits.outputBytes);
  }
  options.budget?.count("printedCells", tableCells);
  options.budget?.count("totalTextElements", elements);
  options.budget?.count("totalTextBytes", bytes);
  return clean;
}
