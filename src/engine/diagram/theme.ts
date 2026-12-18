// The look of a diagram, read from the report's design tokens: the colours and the font Mermaid
// draws with (pdf/chromium/mermaid-config.ts). Each value is checked as a chart checks it
// (tokens/drawing.ts), since it goes into the diagram's SVG; a diagram's own directives cannot
// change it.
import { chartDesign } from "../charts/theme.ts";
import type { TokenGroup } from "../tokens/dtcg.ts";
import { designChecks } from "../tokens/drawing.ts";
import { DiagramDesignError } from "./errors.ts";

/** The values a diagram is drawn with: colours as six-digit hex, the font size in CSS pixels. */
export interface DiagramTheme {
  /** The page behind the diagram: `color.surface.page`. */
  readonly page: string;
  /** The fill of a node, such as a box of a flowchart: `color.surface.subtle`. */
  readonly fill: string;
  /** Labels: `color.text.default`. */
  readonly text: string;
  /** Lines, arrows and the borders of nodes: `color.line.strong`. */
  readonly line: string;
  /** The body font as a CSS font family list: `font.family.body`. */
  readonly fontFamily: string;
  /** The body text's size: `font.size.body`. */
  readonly fontSize: number;
}

function refuse(message: string, token?: string): never {
  throw new DiagramDesignError(message, token);
}

const { colour, pixels, family } = designChecks("a diagram", refuse);

/**
 * The diagram theme of a design, the default design without one, or a DiagramDesignError for a
 * value a diagram cannot use.
 */
export function diagramTheme(tree?: TokenGroup): DiagramTheme {
  const { color, font } = chartDesign(tree, refuse);
  return {
    page: colour(color.surface.page, "color.surface.page"),
    fill: colour(color.surface.subtle, "color.surface.subtle"),
    text: colour(color.text.default, "color.text.default"),
    line: colour(color.line.strong, "color.line.strong"),
    fontFamily: family(font.family.body, "font.family.body"),
    fontSize: pixels(font.size.body, "font.size.body"),
  };
}
