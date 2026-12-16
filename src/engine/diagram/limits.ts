// The limits of a diagram block, with the reason for each. A caller's diagram is untrusted, and
// Mermaid has had diagrams that loop for ever or grow without end: these keep one block from taking
// the time or memory of the whole job. The server's configuration (#30) will make them settings;
// until then these are the values every render uses.

/** The limits one diagram block is checked against. */
export interface DiagramLimits {
  /**
   * The most UTF-8 bytes of diagram source a block may hold. A flowchart with a few hundred nodes
   * is well under it. Mermaid's own limit counts characters and, when it is hit, quietly draws a
   * note instead of the diagram; this one is checked first and fails the block.
   */
  readonly sourceBytes: number;
  /**
   * The most edges a diagram may have. Layout time grows faster than the number of edges, and no
   * diagram that fits on a page needs more. It is Mermaid's own default.
   */
  readonly edges: number;
  /**
   * The most UTF-8 bytes of SVG a diagram may become. It goes into the report as an image, so it
   * counts against the document the print page loads.
   */
  readonly outputBytes: number;
  /**
   * How long drawing one diagram may take, in milliseconds. Mermaid lays out in the browser; a
   * diagram that does not finish in time is stopped with its page.
   */
  readonly timeMs: number;
}

export const DIAGRAM_LIMITS: DiagramLimits = Object.freeze({
  sourceBytes: 50 * 1024,
  edges: 500,
  outputBytes: 2 * 1024 * 1024,
  timeMs: 10_000,
});
