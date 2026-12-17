// The blocks of a report as HTML fragments: the seam between the blocks and the templates (#19).
// Each block renders on its own, from its fields, the request's data sets and the resolved locale,
// to a string of HTML that is safe by construction: every value from the caller went through the
// one escaping helper (html/html.ts), and text blocks through the sanitiser. A template places the
// string as it is, as a value and never as template source; its own escaping must not apply again
// (LiquidJS's outputEscape would write the markup as text). The strings are plain data, so they
// reach a template worker by structured clone. blocks.css styles the classes they use.
import { readFileSync } from "node:fs";
import { ReportTooLargeError, type BudgetCounter, type CountedSetting } from "../budget.ts";
import { ChartError } from "../charts/limits.ts";
import type { Html } from "../html/html.ts";
import { markup, trustedHtml } from "../html/html.ts";
import type { Block, ContentBlock, DiagramBlock, Report } from "../schema/types.ts";
import { TextLimitError } from "../text/limits.ts";
import { renderTextBlock } from "../text/text-block.ts";
import { renderAddress } from "./address.ts";
import { renderChartBlock } from "./chart.ts";
import { renderColumns } from "./columns.ts";
import type { BlockContext } from "./context.ts";
import { renderHeading } from "./heading.ts";
import { renderImage, renderSvg } from "./image/image.ts";
import { renderKeyValue } from "./keyvalue.ts";
import { renderKpi } from "./kpi.ts";
import { renderLineItems } from "./lineitems/lineitems.ts";
import { BLOCK_LIMITS, BlockError, checkOutput } from "./limits.ts";
import { renderCover, renderPagebreak } from "./page.ts";
import { renderPivot } from "./pivot/pivot.ts";
import { renderTable } from "./table/table.ts";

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

const RENDERERS: Renderers = {
  heading: renderHeading,
  text: (block, { budget }) =>
    markup`<div class="ps-text">${trustedHtml(renderTextBlock(block, { budget }))}</div>`,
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
  columns: (block, context) =>
    renderColumns(block, (inner, place) => inBlock(place, () => renderOne(inner, context))),
  pagebreak: renderPagebreak,
  cover: renderCover,
};

/**
 * What one block of each type counts against the report's print budget as a whole: an image or a
 * diagram. Cells are counted where they are known, as each block renders: in printTable (tables,
 * pivots and line items), in the text block, and in the key-value and cover blocks; the pixels of
 * an image in the image block, from its file's header. A columns block counts nothing itself:
 * countReport counts the blocks in its columns. Every type is named, so a new block type cannot
 * leave the budget out unseen.
 */
const COUNTS: Record<Block["type"], CountedSetting | undefined> = {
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
  // a chart is bounded by its own limits (charts/limits.ts), each checked before ECharts starts
  chart: undefined,
  columns: undefined,
  pagebreak: undefined,
  cover: undefined,
};

/**
 * Does the work of the block at `place`, a JSON Pointer to it from where `work` is called. A
 * BlockError's or a TextLimitError's path points into its block, a ReportTooLargeError's or a
 * ChartError's is the block's own; each leaves with the block's place in front, so a caller can
 * name the field. The same error goes on, so a subclass such as PivotViewError keeps its issues.
 */
export function inBlock<T>(place: string, work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (
      error instanceof BlockError ||
      error instanceof ChartError ||
      error instanceof TextLimitError ||
      error instanceof ReportTooLargeError
    ) {
      error.path = place + error.path;
    }
    throw error;
  }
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
 */
export function countReport(report: Report, budget: BudgetCounter): void {
  eachBlock(report, (block, place) => {
    inBlock(place, () => {
      // an own property only, as for the renderers
      const counts = Object.hasOwn(COUNTS, block.type) ? COUNTS[block.type] : undefined;
      if (counts !== undefined) budget.count(counts, 1);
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

/** One block, as renderBlock says; a columns block renders the blocks in its columns through it. */
function renderOne(block: Block | ContentBlock, context: BlockContext): Html {
  // an own property only: a type such as `constructor` is no renderer
  if (!Object.hasOwn(RENDERERS, block.type)) throw new TypeError("Not a block of a known type.");
  const render = RENDERERS[block.type] as (block: Block, context: BlockContext) => Html;
  const html = render(block, context);
  checkOutput(Buffer.byteLength(html.text), { ...BLOCK_LIMITS, ...context.limits });
  return html;
}

let stylesheet: string | undefined;

/** The stylesheet of the blocks' classes, written with the design tokens' CSS properties. */
export function blockStylesheet(): string {
  stylesheet ??= readFileSync(new URL("blocks.css", import.meta.url), "utf8");
  return stylesheet;
}
