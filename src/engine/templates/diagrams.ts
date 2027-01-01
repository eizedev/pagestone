// The diagrams of a report's document: found in the report, and each drawn before the blocks render,
// as drawing takes a page of the browser (document.ts); and all its drawings, which share what they
// may carry of the operator's fonts.
import { eachBlock } from "../blocks/render.ts";
import type { BlockContext } from "../blocks/context.ts";
import { logoText } from "../blocks/image/image.ts";
import { PRINT_BUDGET, type BudgetCounter, type PrintBudget } from "../budget.ts";
import { renderDiagramBlock } from "../diagram/diagram-block.ts";
import { BLOCK_LIMITS, base64Length } from "../blocks/limits.ts";
import { DIAGRAM_LIMITS, type DiagramLimits } from "../diagram/limits.ts";
import type { MermaidRenderer } from "../diagram/renderer.ts";
import type { DiagramTheme } from "../diagram/theme.ts";
import type { Drawing } from "../fonts/carried.ts";
import type { DiagramBlock, Logo, Report } from "../schema/types.ts";
import { withoutEditorText } from "../svg/editor.ts";
import { utf8Bytes } from "../text/limits.ts";
import { warnAt, type Warn } from "../warnings.ts";

/** A diagram block with its place in the report. */
export interface PlacedDiagram {
  readonly block: DiagramBlock;
  readonly place: string;
}

/** What the operator allows a report's drawings, where it is not the default. */
interface DrawingLimits {
  readonly budget?: Partial<PrintBudget>;
  readonly diagramLimits?: Partial<DiagramLimits> | undefined;
}

/** The diagram blocks of the report, in order. */
export function diagramsOf(report: Report): PlacedDiagram[] {
  const diagrams: PlacedDiagram[] = [];
  eachBlock(report, (block, place) => {
    if (block.type === "diagram") diagrams.push({ block, place });
  });
  return diagrams;
}

/**
 * Every drawing of the report that becomes an image with fonts of its own: its diagrams, its SVG
 * blocks and its covers' SVG logos. An SVG is the text its check reads, so a font it names counts.
 * The operator's logo is one entry, however many covers show it: nothing has counted them yet.
 *
 * They are read before the blocks count, so only within the limits they count against: of a report
 * over one of them it gives none, since no drawing of it prints (countReport, drawDiagrams,
 * blocks/image/image.ts refuse it).
 */
export function drawingsOf(
  report: Report,
  { logo, limits }: Pick<BlockContext, "logo" | "limits">,
  { budget, diagramLimits }: DrawingLimits = {},
): Drawing[] {
  const most = { ...PRINT_BUDGET, ...budget };
  const { sourceBytes } = { ...DIAGRAM_LIMITS, ...diagramLimits };
  const { svgBytes } = { ...BLOCK_LIMITS, ...limits };
  const diagrams: string[] = [];
  const svgs: string[] = [];
  const logos: Logo[] = [];
  let bareCovers = 0;
  eachBlock(report, (block) => {
    if (block.type === "diagram") diagrams.push(block.content);
    else if (block.type === "svg") svgs.push(block.content);
    else if (block.type !== "cover") return;
    else if (block.logo === undefined) bareCovers += 1;
    else if (block.logo.mediaType === "image/svg+xml") logos.push(block.logo);
  });
  if (diagrams.length > most.diagrams) return [];
  if (diagrams.some((source) => utf8Bytes(source) > sourceBytes)) return [];
  // a logo's size is known before it is decoded, as its own check knows it
  if (logos.some(({ content }) => content.length > base64Length(svgBytes))) return [];
  for (const shown of logos) svgs.push(logoText(shown) ?? "");
  const sizes = svgs.map(utf8Bytes);
  if (sizes.some((size) => size > svgBytes)) return [];
  if (sizes.reduce((sum, size) => sum + size, 0) > most.totalSvgBytes) return [];
  const shared = logo === undefined || bareCovers === 0 ? undefined : logoText(logo);
  const svgDrawing = (svg: string, copies = 1) =>
    ({ kind: "svg", text: withoutEditorText(svg), copies }) as const;
  return [
    ...diagrams.map((text) => ({ kind: "diagram", text }) as const),
    ...svgs.map((svg) => svgDrawing(svg)),
    ...(shared === undefined ? [] : [svgDrawing(shared, bareCovers)]),
  ];
}

/**
 * The image of each diagram block, drawn one after the other in `theme`, so a report takes one
 * page of the browser at a time, each counting its SVG's bytes in `budget` and warning at its place
 * in the request. Throws a DiagramError or a ReportTooLargeError with the block's place.
 */
export async function drawDiagrams(
  diagrams: readonly PlacedDiagram[],
  mermaid: MermaidRenderer | undefined,
  drawing: {
    budget: BudgetCounter;
    theme: DiagramTheme | undefined;
    limits: Partial<DiagramLimits> | undefined;
    warn: Warn | undefined;
  },
  signal: AbortSignal,
): Promise<Map<DiagramBlock, string>> {
  const drawn = new Map<DiagramBlock, string>();
  if (diagrams.length === 0) return drawn;
  if (mermaid === undefined) throw new TypeError("A report with a diagram needs a renderer.");
  for (const { block, place } of diagrams) {
    // a block a caller in code placed twice is drawn and checked once, so its bytes count once;
    // it still counts twice as a diagram (countReport)
    if (drawn.has(block)) continue;
    const { budget, theme, limits, warn } = drawing;
    const options = {
      path: place,
      signal,
      budget,
      theme,
      warn: warnAt(warn, `/report${place}`),
      ...(limits === undefined ? {} : { limits }),
    };
    drawn.set(block, await renderDiagramBlock(mermaid, block, options));
  }
  return drawn;
}
