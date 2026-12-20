// A text block: Markdown or an HTML fragment from a caller, printed in the report's design. Both
// formats take the same path: Markdown becomes HTML without raw HTML, and every HTML is sanitised.
// A whole HTML page with its own styles is a template, not a text block.
import type { BudgetCounter } from "../budget.ts";
import { TEXT_LIMITS, TextLimitError, utf8Bytes, type TextLimits } from "./limits.ts";
import { warning, type Warn } from "../warnings.ts";
import { markdownToHtml } from "./markdown.ts";
import { sanitiseHtml, type Dropped } from "./sanitise.ts";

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
  /** What takes the block's warning text-content-dropped, at `/content`. Without it, none warns. */
  readonly warn?: Warn | undefined;
}

/** "1 image", "2 images". */
const counted = (count: number, one: string, many: string) =>
  `${String(count)} ${count === 1 ? one : many}`;

/**
 * The warning text-content-dropped for what sanitising left out, or undefined for nothing. It
 * counts by kind and names nothing of the text: an address or a style can be customer data too.
 */
function droppedWarning(dropped: Dropped) {
  const parts = [
    dropped.links > 0 && counted(dropped.links, "link address", "link addresses"),
    dropped.images > 0 && counted(dropped.images, "image", "images"),
    dropped.elements > 0 && counted(dropped.elements, "element", "elements"),
    dropped.attributes > 0 && counted(dropped.attributes, "attribute", "attributes"),
  ].filter((part) => part !== false);
  const last = parts.pop();
  if (last === undefined) return undefined;
  const list = parts.length === 0 ? last : `${parts.join(", ")} and ${last}`;
  return warning(
    "text-content-dropped",
    `The text left out ${list} that a report does not print; the rest of it prints.`,
    "/content",
  );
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
      ? markdownToHtml(block.content, limits)
      : { html: block.content, images: 0 };
  // the sanitiser checks the tree it will build against the limits before it builds it
  const { html: clean, tableCells, elements, dropped } = sanitiseHtml(html, limits);
  const bytes = utf8Bytes(clean);
  if (bytes > limits.outputBytes) {
    throw new TextLimitError("text-output-too-large", limits.outputBytes, bytes);
  }
  options.budget?.count("printedCells", tableCells);
  options.budget?.count("totalTextElements", elements);
  options.budget?.count("totalTextBytes", bytes);
  const left = droppedWarning({ ...dropped, images: dropped.images + images });
  if (left !== undefined) options.warn?.(left);
  return clean;
}
