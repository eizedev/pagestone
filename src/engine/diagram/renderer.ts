// What draws a Mermaid diagram. The Chromium engine is the one built-in renderer: Mermaid needs a
// browser, and the engine's shared browser is already there (pdf/chromium/mermaid-page.ts).
import type { DiagramLimits } from "./limits.ts";
import type { Warn } from "../warnings.ts";
import type { DiagramTheme } from "./theme.ts";

export interface RenderMermaidOptions {
  /**
   * Ends the drawing when it aborts, such as at the job's time limit (job.ts): the renderer stops
   * the page that draws, and rejects with the signal's reason.
   */
  readonly signal?: AbortSignal | undefined;
  /** The look to draw in: the report's design (diagramTheme). Default: the default design's. */
  readonly theme?: DiagramTheme | undefined;
  /** What takes the warning diagram-content-dropped, at the block's `/content`. */
  readonly warn?: Warn | undefined;
}

/** Draws Mermaid diagrams to SVG. */
export interface MermaidRenderer {
  /**
   * The SVG of one Mermaid diagram, as XML text that is not checked yet: renderDiagramBlock checks
   * it before it reaches a report. Throws a DiagramError without a path for a broken diagram, one
   * over the edge or output limit, or one that took longer than `timeMs`. It does not check
   * `sourceBytes`: renderDiagramBlock does, before it calls this.
   */
  renderMermaid(
    source: string,
    limits: DiagramLimits,
    options?: RenderMermaidOptions,
  ): Promise<string>;
}
