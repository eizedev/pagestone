// A diagram block: Mermaid source from a caller, drawn to SVG in a page of its own and placed in
// the report as an image. The report schema describes the block (schema/blocks/diagram.ts);
// renderDocument draws each one before the blocks render.
import { ReportTooLargeError, type BudgetCounter } from "../budget.ts";
import { PdfEngineError } from "../pdf/pdf-engine.ts";
import type { DiagramBlock } from "../schema/types.ts";
import { checkDrawing, svgImage } from "../svg/check.ts";
import { SvgRefusal } from "../svg/refusal.ts";
import { utf8Bytes } from "../text/limits.ts";
import type { Warn } from "../warnings.ts";
import { DiagramError } from "./errors.ts";
import { DIAGRAM_LIMITS, type DiagramLimits } from "./limits.ts";
import type { MermaidRenderer } from "./renderer.ts";
import type { DiagramTheme } from "./theme.ts";

/** How a diagram's source is written. Mermaid is the one format; Kroki's come later (#51). */
export type DiagramFormat = DiagramBlock["format"];

// a diagram's alternative text is Mermaid's `accTitle`, written in the source
export type { DiagramBlock };

export interface DiagramBlockOptions {
  /** The block's place in the report as a JSON Pointer, such as `/sections/0/blocks/2`. */
  readonly path?: string;
  /** Limits to use instead of the defaults in DIAGRAM_LIMITS. */
  readonly limits?: Partial<DiagramLimits>;
  /** Ends the drawing when it aborts, such as at the job's time limit (job.ts). */
  readonly signal?: AbortSignal | undefined;
  /** The report's print budget, which counts the drawn SVG's bytes against `totalSvgBytes`. */
  readonly budget?: BudgetCounter | undefined;
  /** The look to draw in: the report's design (diagramTheme). Default: the default design's. */
  readonly theme?: DiagramTheme | undefined;
  /** What takes the block's warning diagram-content-dropped, at `/content`. */
  readonly warn?: Warn | undefined;
}

/** The diagram's SVG through the SVG check, or a DiagramError "diagram-content" with its reason. */
function checkDiagram(xml: string) {
  try {
    return checkDrawing(xml, "diagram");
  } catch (error) {
    if (error instanceof SvgRefusal)
      throw new DiagramError("diagram-content", {}, { cause: error });
    throw error;
  }
}

/**
 * The <img> of a diagram block, ready for a template to place as a value. Throws a DiagramError
 * with the block's path when the diagram is over a limit, broken, draws markup a report does not
 * take, or brings down the page that draws it, and a ReportTooLargeError with the block's path
 * when its SVG takes the report over `totalSvgBytes`.
 */
export async function renderDiagramBlock(
  renderer: MermaidRenderer,
  block: DiagramBlock,
  options: DiagramBlockOptions = {},
): Promise<string> {
  const limits: DiagramLimits = { ...DIAGRAM_LIMITS, ...options.limits };
  try {
    if (utf8Bytes(block.content) > limits.sourceBytes) {
      throw new DiagramError("diagram-source-too-large", { limit: limits.sourceBytes });
    }
    const { signal, theme, warn } = options;
    const xml = await renderer.renderMermaid(block.content, limits, { signal, theme, warn });
    const bytes = utf8Bytes(xml);
    if (bytes > limits.outputBytes) {
      throw new DiagramError("diagram-output-too-large", { limit: limits.outputBytes });
    }
    // the bytes of all SVG the check reads, before the check, whose time grows with them
    options.budget?.count("totalSvgBytes", bytes);
    return svgImage(checkDiagram(xml));
  } catch (error) {
    // an abort is the job's, not the diagram's: it keeps its reason, whatever the page reported
    if (options.signal?.aborted) throw options.signal.reason as Error;
    const path = options.path ?? "";
    if (error instanceof DiagramError) throw error.at(path);
    if (error instanceof ReportTooLargeError) error.path = path + error.path;
    // a crash or a navigation of the drawing page aborts the diagram at its path; a closed engine stays
    // the engine's own problem
    if (
      error instanceof PdfEngineError &&
      (error.code === "print-crash" || error.code === "print-navigation")
    ) {
      throw new DiagramError("diagram-aborted", { path }, { cause: error });
    }
    throw error;
  }
}
