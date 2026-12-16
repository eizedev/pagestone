// A text block: Markdown or an HTML fragment from a caller, printed in the operator's design. Both
// formats take the same path: Markdown becomes HTML without raw HTML, and every HTML is sanitised.
// A whole HTML page with its own styles is a template, not a text block.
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
  readonly limits?: Partial<TextLimits>;
}

function checkOutput(html: string, limit: number): void {
  if (utf8Bytes(html) > limit) throw new TextLimitError("text-output-too-large", limit);
}

/**
 * The sanitised HTML of a text block, ready for a template to place as a value. Throws a
 * TextLimitError when the block is over one of its limits.
 */
export function renderTextBlock(block: TextBlock, options: TextBlockOptions = {}): string {
  const limits: TextLimits = { ...TEXT_LIMITS, ...options.limits };
  if (utf8Bytes(block.content) > limits.sourceBytes) {
    throw new TextLimitError("text-source-too-large", limits.sourceBytes);
  }
  const html = block.format === "markdown" ? markdownToHtml(block.content, limits) : block.content;
  // Markdown's HTML is checked before sanitising too: jsdom's time and memory grow with the HTML
  // it parses. An HTML fragment is already within the source limit, which is the smaller one.
  checkOutput(html, limits.outputBytes);
  const clean = sanitiseHtml(html, limits.nestingDepth);
  checkOutput(clean, limits.outputBytes);
  return clean;
}
