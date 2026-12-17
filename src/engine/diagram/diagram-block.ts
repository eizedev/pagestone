// A diagram block: Mermaid source from a caller, drawn to SVG in a page of its own and placed in
// the report as an image. The report schema (#11, #14) will describe the block; this is the input
// the engine takes until then.
import { PdfEngineError } from "../pdf/pdf-engine.ts";
import { checkDrawing, svgImage } from "../svg/check.ts";
import { SvgRefusal } from "../svg/refusal.ts";
import { utf8Bytes } from "../text/limits.ts";
import { DiagramError } from "./errors.ts";
import { DIAGRAM_LIMITS, type DiagramLimits } from "./limits.ts";
import type { MermaidRenderer } from "./renderer.ts";

/** How a diagram's source is written. Mermaid is the one format; Kroki's come later (#51). */
export type DiagramFormat = "mermaid";

/** A diagram in a report. Its alternative text is Mermaid's `accTitle`, written in the source. */
export interface DiagramBlock {
  readonly type: "diagram";
  readonly format: DiagramFormat;
  readonly content: string;
}

export interface DiagramBlockOptions {
  /** The block's place in the report as a JSON Pointer, such as `/sections/0/blocks/2`. */
  readonly path?: string;
  /** Limits to use instead of the defaults in DIAGRAM_LIMITS. */
  readonly limits?: Partial<DiagramLimits>;
  /** Ends the drawing when it aborts, such as at the job's time limit (job.ts). */
  readonly signal?: AbortSignal | undefined;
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
 * take, or brings down the page that draws it.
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
    const xml = await renderer.renderMermaid(block.content, limits, { signal: options.signal });
    if (utf8Bytes(xml) > limits.outputBytes) {
      throw new DiagramError("diagram-output-too-large", { limit: limits.outputBytes });
    }
    return svgImage(checkDiagram(xml));
  } catch (error) {
    // an abort is the job's, not the diagram's: it keeps its reason, whatever the page reported
    if (options.signal?.aborted) throw options.signal.reason as Error;
    const path = options.path ?? "";
    if (error instanceof DiagramError) throw error.at(path);
    // a crash or a navigation while drawing is most likely the diagram's doing; a closed engine is not
    if (
      error instanceof PdfEngineError &&
      (error.code === "crash" || error.code === "navigation")
    ) {
      throw new DiagramError("diagram-aborted", { path }, { cause: error });
    }
    throw error;
  }
}
