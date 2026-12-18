// Mermaid's settings for every diagram: its strictest security level, no HTML in labels, and the
// look of the default design tokens. A diagram can carry settings of its own, in a `%%{init}%%`
// directive or in front matter; Mermaid drops each key named in `secure` from them, at any depth,
// so a diagram cannot loosen the security level, bring HTML labels or CSS, or change the design.
import type { MermaidConfig } from "mermaid";
import type { DiagramLimits } from "../../diagram/limits.ts";
import { defaultLength } from "../../tokens/defaults.ts";
import { tokens } from "../../tokens/generated/default.ts";
import { cssPixels } from "../../tokens/values.ts";

/** The settings a diagram's own directives and front matter cannot change. */
const SECURE = [
  // Mermaid's own list
  ...[
    "secure",
    "securityLevel",
    "startOnLoad",
    "maxTextSize",
    "suppressErrorRendering",
    "maxEdges",
  ],
  // HTML labels and the sanitiser's settings: HTML in a label is a way out of the SVG
  ...["htmlLabels", "dompurifyConfig"],
  // the design: it comes from the design tokens, and CSS in a diagram could load something
  ...["theme", "themeVariables", "themeCSS", "fontFamily", "altFontFamily", "fontSize", "darkMode"],
  // the same drawing for the same request: random looks and ids stay fixed
  ...["look", "handDrawnSeed", "deterministicIds", "deterministicIDSeed", "layout"],
  // markers addressed through the page's own address, which the SVG check refuses
  "arrowMarkerAbsolute",
];

/** Mermaid's settings for diagrams within `limits`, in the default design. */
export function mermaidConfig(limits: DiagramLimits): MermaidConfig {
  const { color, font } = tokens;
  return {
    startOnLoad: false,
    securityLevel: "strict",
    htmlLabels: false,
    // an error throws instead of drawing a note into the page
    suppressErrorRendering: true,
    // ids from a counter, not at random, so the same request gives the same PDF
    deterministicIds: true,
    // renderDiagramBlock checks the byte limit first; a character is at least one byte
    maxTextSize: limits.sourceBytes,
    maxEdges: limits.edges,
    theme: "base",
    fontFamily: font.family.body,
    themeVariables: {
      fontFamily: font.family.body,
      // the body text's size, in the CSS pixels Mermaid measures its labels in
      fontSize: `${String(cssPixels({ value: defaultLength("font.size.body"), unit: "pt" }))}px`,
      background: color.surface.page,
      primaryColor: color.surface.subtle,
      primaryTextColor: color.text.default,
      primaryBorderColor: color.line.strong,
      lineColor: color.line.strong,
      textColor: color.text.default,
    },
    secure: SECURE,
  };
}
