// What draws a Mermaid diagram. The Chromium engine is the one built-in renderer: Mermaid needs a
// browser, and the engine's shared browser is already there (pdf/chromium/mermaid-page.ts).
import type { DiagramLimits } from "./limits.ts";

/** Draws Mermaid diagrams to SVG. */
export interface MermaidRenderer {
  /**
   * The SVG of one Mermaid diagram, as XML text that is not checked yet: renderDiagramBlock checks
   * it before it reaches a report. Throws a DiagramError without a path for a broken diagram, one
   * over the edge or output limit, or one that took longer than `timeMs`. It does not check
   * `sourceBytes`: renderDiagramBlock does, before it calls this.
   */
  renderMermaid(source: string, limits: DiagramLimits): Promise<string>;
}
