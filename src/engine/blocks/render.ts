// The blocks of a report as HTML fragments: the seam between the blocks and the templates (#19).
// Each block renders on its own, from its fields, the request's data sets and the resolved locale,
// to a string of HTML that is safe by construction: every value from the caller went through the
// one escaping helper (html/html.ts), and text blocks through the sanitiser. A template places the
// string as it is, as a value and never as template source; its own escaping must not apply again
// (LiquidJS's outputEscape would write the markup as text). The strings are plain data, so they
// reach a template worker by structured clone. blocks.css styles the classes they use.
import { readFileSync } from "node:fs";
import {
  besideOthers,
  ReportTooLargeError,
  type BudgetCounter,
  type CountedSetting,
} from "../budget.ts";
import { ChartDesignError, ChartError } from "../charts/limits.ts";
import type { Html } from "../html/html.ts";
import { markup, trustedHtml } from "../html/html.ts";
import type { Block, ContentBlock, DiagramBlock, Report, TextBlock } from "../schema/types.ts";
import { TextLimitError } from "../text/limits.ts";
import { renderTextBlock } from "../text/text-block.ts";
import { renderAddress } from "./address.ts";
import { renderChartBlock } from "./chart.ts";
import { columnLayout, renderColumns } from "./columns.ts";
import type { BlockContext } from "./context.ts";
import { renderHeading } from "./heading.ts";
import { renderImage, renderSvg } from "./image/image.ts";
import { renderKeyValue } from "./keyvalue.ts";
import { renderKpi } from "./kpi.ts";
import { renderLineItems } from "./lineitems/lineitems.ts";
import { BLOCK_LIMITS, BlockError, byteCounter } from "./limits.ts";
import { coverLogo, renderCover, renderPagebreak } from "./page.ts";
import { renderPivot } from "./pivot/pivot.ts";
import { renderTable } from "./table/table.ts";
import { warnAt } from "../warnings.ts";

type Renderers = {
  [T in Block["type"]]: (block: Extract<Block, { type: T }>, context: BlockContext) => Html;
};

/** A diagram block's image, drawn before the blocks render; a block nobody drew is a caller's mistake. */
function renderDiagram(block: DiagramBlock, context: BlockContext): Html {
  const image = context.diagram?.(block);
  if (image === undefined) throw new TypeError("The diagram block was not drawn.");
  // renderDiagramBlock made the <img> from the checked SVG, with every attribute escaped
  return markup`<div class="ps-image">${trustedHtml(image)}</div>`;
}

/** A text block's sanitised text; a choice nobody made (values/fill.ts) is a caller's mistake. */
function renderText({ type, format, content }: TextBlock, context: BlockContext): Html {
  if (typeof content !== "string") throw new TypeError("The text block's text was not picked.");
  const { budget, textLimits: limits, values, warn } = context;
  const text = renderTextBlock({ type, format, content }, { budget, limits, values, warn });
  return markup`<div class="ps-text">${trustedHtml(text)}</div>`;
}

const RENDERERS: Renderers = {
  heading: renderHeading,
  text: renderText,
  kpi: renderKpi,
  table: renderTable,
  pivot: renderPivot,
  image: renderImage,
  svg: renderSvg,
  address: renderAddress,
  keyvalue: renderKeyValue,
  lineitems: renderLineItems,
  diagram: renderDiagram,
  chart: renderChartBlock,
  columns: (block, context) => {
    const beside = inColumn(context);
    const count = countedIn(context);
    return renderColumns(block, columnLayout(block, beside), (inner, place, column) =>
      count(inBlock(place, () => renderOne(inner, warnedAt(column, place)))),
    );
  },
  pagebreak: renderPagebreak,
  cover: renderCover,
};

/**
 * What one block of each type counts against the report's print budget as a whole: an image or a
 * diagram. Cells are counted where they are known, as each block renders: in printTable (tables,
 * pivots and line items), in the text block, and in the key-value and cover blocks; the pixels and
 * bytes of an image, also of a cover's logo, and the drawing cost and bytes of a drawing, in
 * blocks/image/image.ts. A cover counts one image when it shows a logo. A columns block counts
 * nothing itself: countReport counts the blocks in its columns. Every type is named, so a new block
 * type cannot leave the budget out unseen.
 */
const COUNTS: Record<Block["type"], CountedSetting | "logo" | undefined> = {
  heading: undefined,
  text: undefined,
  kpi: undefined,
  table: undefined,
  pivot: undefined,
  image: "images",
  svg: "images",
  address: undefined,
  keyvalue: undefined,
  lineitems: undefined,
  diagram: "diagrams",
  chart: "charts",
  columns: undefined,
  pagebreak: undefined,
  cover: "logo",
};

/**
 * Whether the text in a block's HTML counts as `totalOtherTextBytes`. Not that of a text block,
 * which counts its own, of a drawing, which has limits of its own, or of a columns block, whose
 * inner blocks count theirs. Every type is named, as above.
 */
const COUNTS_TEXT: Record<Block["type"], boolean> = {
  heading: true,
  text: false,
  kpi: true,
  table: true,
  pivot: true,
  image: false,
  svg: false,
  address: true,
  keyvalue: true,
  lineitems: true,
  diagram: false,
  chart: false,
  columns: false,
  pagebreak: false,
  cover: true,
};

/** The UTF-8 bytes of the text in `html`, which this engine made: all that stands outside its tags. */
function textBytes(html: string): number {
  let bytes = 0;
  for (let at = 0; at < html.length;) {
    const tag = html.indexOf("<", at);
    const end = tag === -1 ? html.length : tag;
    if (end > at) bytes += Buffer.byteLength(html.slice(at, end));
    if (tag === -1) break;
    // every value in an attribute is escaped, so the next ">" ends the tag
    const close = html.indexOf(">", tag);
    if (close === -1) break;
    at = close + 1;
  }
  return bytes;
}

/**
 * Does the work of the block at `place`, a JSON Pointer to it from where `work` is called. A
 * BlockError's or a TextLimitError's path points into its block, a ReportTooLargeError's or a
 * ChartError's is the block's own; each leaves with the block's place in front, so a caller can name the field. The
 * same error goes on, so a PivotViewError's issues get the place too. Work that returns a
 * promise has its rejection placed the same way.
 */
export function inBlock<T>(place: string, work: () => T): T {
  try {
    const result = work();
    if (result instanceof Promise) {
      return result.catch((error: unknown) => {
        throw placed(place, error);
      }) as T;
    }
    return result;
  } catch (error) {
    throw placed(place, error);
  }
}

/** `error`, with `place` in front of its path when it is an error of a block (inBlock). */
function placed(place: string, error: unknown): unknown {
  if (error instanceof BlockError) error.placeIn(place);
  else if (
    // a design error's path is its token in the request, no place in the report
    (error instanceof ChartError && !(error instanceof ChartDesignError)) ||
    error instanceof TextLimitError ||
    error instanceof ReportTooLargeError
  ) {
    error.path = place + error.path;
  }
  return error;
}

/** Calls `visit` with `block`, then with each block in its columns, with its place under `block`. */
function walk(block: Block, place: string, visit: (block: Block, place: string) => void): void {
  visit(block, place);
  if (block.type !== "columns") return;
  block.columns.forEach((column, i) => {
    column.blocks.forEach((inner, j) => {
      walk(inner, `${place}/columns/${String(i)}/blocks/${String(j)}`, visit);
    });
  });
}

/**
 * Calls `visit` with every block of the report, a columns block before the blocks in its columns,
 * each with its place in the report as a JSON Pointer.
 */
export function eachBlock(report: Report, visit: (block: Block, place: string) => void): void {
  report.sections.forEach(({ blocks }, index) => {
    blocks.forEach((block, at) => {
      walk(block, blockPlace(index, at), visit);
    });
  });
}

/** The place of a block of a section, as a JSON Pointer into the report. */
export const blockPlace = (section: number, at: number) =>
  `/sections/${String(section)}/blocks/${String(at)}`;

/**
 * Counts what each block of the report places as a whole against its print budget, the blocks in
 * columns too. renderDocument counts this way before any block renders, so a report with too many
 * diagrams fails before the first is drawn. The error names the place of the block that went over.
 * `context` holds the template's logo, which a cover without a logo of its own shows.
 */
export function countReport(
  report: Report,
  budget: BudgetCounter,
  context: Pick<BlockContext, "logo" | "brokenLogo"> = {},
): void {
  eachBlock(report, (block, place) => {
    inBlock(place, () => {
      // an own property only, as for the renderers
      const counts = Object.hasOwn(COUNTS, block.type) ? COUNTS[block.type] : undefined;
      if (counts === "logo") {
        if (block.type === "cover" && coverLogo(block, context) !== undefined) {
          budget.count("images", 1);
        }
      } else if (counts !== undefined) budget.count(counts, 1);
    });
  });
}

/**
 * The HTML of one block of a report that passed validation. Throws a BlockError, or a
 * TextLimitError for a text block, when the block cannot be rendered within its limits, and a
 * ReportTooLargeError when it takes the report over the print budget in `context.budget`.
 */
export function renderBlock(block: Block, context: BlockContext): string {
  return renderOne(block, context).text;
}

/**
 * The HTML of one block, as renderBlock says, with `turn` awaited before each block that renders
 * on its own: this block, or each block in its columns. A block cannot be stopped while it renders
 * on the main thread; between them, `turn` gives the event loop back and may throw to stop.
 */
export async function renderBlockInTurns(
  block: Block,
  context: BlockContext,
  turn: () => Promise<void>,
): Promise<string> {
  if (block.type !== "columns") {
    await turn();
    return renderOne(block, context).text;
  }
  // the layout first: it checks the widths before any block renders
  const layout = columnLayout(block, inColumn(context));
  const count = countedIn(context);
  const rendered = new Map<string, Html>();
  for (const [i, column] of block.columns.entries()) {
    const beside = layout.contexts[i] ?? context;
    for (const [j, inner] of column.blocks.entries()) {
      const place = `/columns/${String(i)}/blocks/${String(j)}`;
      await turn();
      const html = inBlock(place, () => renderOne(inner, warnedAt(beside, place)));
      rendered.set(place, count(html));
    }
  }
  // each block was rendered above, at the place renderColumns asks for
  const html = renderColumns(block, layout, (_inner, place) => rendered.get(place) ?? markup``);
  return checkedOutput(html, context).text;
}

/** The context of a block in a column: its rows share their height with the blocks beside it. */
function inColumn(context: BlockContext): BlockContext {
  const { budget } = context;
  return budget === undefined ? context : { ...context, budget: besideOthers(budget) };
}

/** The context of the block at `place` in a block of `context`: its warnings name their place. */
export function warnedAt(context: BlockContext, place: string): BlockContext {
  const warn = warnAt(context.warn, place);
  return warn === undefined ? context : { ...context, warn };
}

/** One block, as renderBlock says; a columns block renders the blocks in its columns through it. */
function renderOne(block: Block | ContentBlock, context: BlockContext): Html {
  // an own property only: a type such as `constructor` is no renderer
  if (!Object.hasOwn(RENDERERS, block.type)) throw new TypeError("Not a block of a known type.");
  const render = RENDERERS[block.type] as (block: Block, context: BlockContext) => Html;
  const html = checkedOutput(render(block, context), context);
  if (context.budget !== undefined && COUNTS_TEXT[block.type]) {
    context.budget.count("totalOtherTextBytes", textBytes(html.text));
  }
  return html;
}

/** `html`, unless it is over the byte limit of one block. */
const checkedOutput = (html: Html, context: BlockContext): Html => countedIn(context)(html);

/** Counts the blocks of the columns as they come, so they do not fill the memory together. */
function countedIn(context: BlockContext): (html: Html) => Html {
  const count = byteCounter({ ...BLOCK_LIMITS, ...context.limits });
  return (html) => {
    count(Buffer.byteLength(html.text));
    return html;
  };
}

let stylesheet: string | undefined;

/** The stylesheet of the blocks' classes, written with the design tokens' CSS properties. */
export function blockStylesheet(): string {
  stylesheet ??= readFileSync(new URL("blocks.css", import.meta.url), "utf8");
  return stylesheet;
}
