// The diagrams of a report's document: found in the report, and each drawn before the blocks render,
// as drawing takes a page of the browser (document.ts).
import { eachBlock } from "../blocks/render.ts";
import type { BudgetCounter } from "../budget.ts";
import { renderDiagramBlock } from "../diagram/diagram-block.ts";
import type { DiagramLimits } from "../diagram/limits.ts";
import type { MermaidRenderer } from "../diagram/renderer.ts";
import type { DiagramTheme } from "../diagram/theme.ts";
import type { DiagramBlock, Report } from "../schema/types.ts";
import { warnAt, type Warn } from "../warnings.ts";

/** A diagram block with its place in the report. */
export interface PlacedDiagram {
  readonly block: DiagramBlock;
  readonly place: string;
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
