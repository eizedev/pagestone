// A renderer draws a block that is no HTML as finished SVG for the print page (AGENTS.md, rendering
// rules). The ECharts renderer draws charts; diagrams (#17) and other chart engines can follow
// behind the same interface.

/**
 * Draws one kind of block as SVG for the print page: HTML-serialised, to place inline as it is,
 * not a standalone SVG file.
 */
export interface Renderer<Input, Options> {
  /**
   * The SVG of `input`. The input is untrusted and checked again here, also when its type says it
   * is checked: a caller in JavaScript, or JSON, can send anything.
   */
  render(input: Input, options: Options): Promise<string>;
}
