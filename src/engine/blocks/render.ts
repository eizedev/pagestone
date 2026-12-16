// The blocks of a report as HTML fragments: the seam between the blocks and the templates (#19).
// Each block renders on its own, from its fields, the request's data sets and the resolved locale,
// to a string of HTML that is safe by construction: every value from the caller went through the
// one escaping helper (html/html.ts), and text blocks through the sanitiser. A template places the
// string as it is, as a value and never as template source; its own escaping must not apply again
// (LiquidJS's outputEscape would write the markup as text). The strings are plain data, so they
// reach a template worker by structured clone. blocks.css styles the classes they use.
import { readFileSync } from "node:fs";
import type { BudgetCounter, CountedSetting } from "../budget.ts";
import type { Html } from "../html/html.ts";
import { markup, trustedHtml } from "../html/html.ts";
import type { Block } from "../schema/types.ts";
import { renderTextBlock } from "../text/text-block.ts";
import type { BlockContext } from "./context.ts";
import { renderHeading } from "./heading.ts";
import { renderImage, renderSvg } from "./image/image.ts";
import { renderKpi } from "./kpi.ts";
import { BLOCK_LIMITS, checkOutput } from "./limits.ts";
import { renderPivot } from "./pivot/pivot.ts";
import { renderTable } from "./table/table.ts";

type Renderers = {
  [T in Block["type"]]: (block: Extract<Block, { type: T }>, context: BlockContext) => Html;
};

const RENDERERS: Renderers = {
  heading: renderHeading,
  text: (block, { budget }) =>
    markup`<div class="ps-text">${trustedHtml(renderTextBlock(block, { budget }))}</div>`,
  kpi: renderKpi,
  table: renderTable,
  pivot: renderPivot,
  image: renderImage,
  svg: renderSvg,
};

/**
 * What one block of each type counts against the report's print budget as a whole: an image or a
 * diagram. Cells are counted where they are known, in printTable and in the text block. Every type
 * is named, so a new block type cannot leave the budget out unseen.
 */
const COUNTS: Record<Block["type"], CountedSetting | undefined> = {
  heading: undefined,
  text: undefined,
  kpi: undefined,
  table: undefined,
  pivot: undefined,
  image: "images",
  svg: "images",
};

/**
 * Counts what `block` places as a whole against the report's print budget. renderDocument counts
 * every block of a report this way before any block renders, so a report with too many diagrams
 * fails before the first is drawn.
 */
export function countBlock(block: Block, budget: BudgetCounter): void {
  // an own property only, as for the renderers
  const counts = Object.hasOwn(COUNTS, block.type) ? COUNTS[block.type] : undefined;
  if (counts !== undefined) budget.count(counts, 1);
}

/**
 * The HTML of one block of a report that passed validation. Throws a BlockError, or a
 * TextLimitError for a text block, when the block cannot be rendered within its limits, and a
 * ReportTooLargeError when it takes the report over the print budget in `context.budget`.
 */
export function renderBlock(block: Block, context: BlockContext): string {
  // an own property only: a type such as `constructor` is no renderer
  if (!Object.hasOwn(RENDERERS, block.type)) throw new TypeError("Not a block of a known type.");
  const render = RENDERERS[block.type] as (block: Block, context: BlockContext) => Html;
  const { text } = render(block, context);
  checkOutput(Buffer.byteLength(text), { ...BLOCK_LIMITS, ...context.limits });
  return text;
}

let stylesheet: string | undefined;

/** The stylesheet of the blocks' classes, written with the design tokens' CSS properties. */
export function blockStylesheet(): string {
  stylesheet ??= readFileSync(new URL("blocks.css", import.meta.url), "utf8");
  return stylesheet;
}
