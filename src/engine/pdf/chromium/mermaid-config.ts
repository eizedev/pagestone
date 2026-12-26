// Mermaid's settings for every diagram: its strict security level and the look of the report's
// design tokens (diagram/theme.ts). A diagram can carry settings of its own, in a `%%{init}%%`
// directive or in front matter. Mermaid drops from them the keys only a host may set, such as the
// security level and the limits, and those named in `secure`, but `secure` reaches only the top
// level. LOCKED_SETTINGS names the settings inside a section, such as `sequence.actorFontSize`,
// that the drawing page drops as well (mermaid-page.ts). So a diagram cannot loosen the security
// level or change the design.
import type { InitializeConfig } from "mermaid";
import type { DiagramLimits } from "../../diagram/limits.ts";
import type { DiagramTheme } from "../../diagram/theme.ts";

/** The kinds of element of a C4 diagram, each with its external, database and queue forms. */
const C4_ELEMENTS = [
  ...["person", "external_person", "boundary", "message"],
  ...["system", "container", "component"].flatMap((element) =>
    ["", "external_"].flatMap((external) =>
      ["", "_db", "_queue"].map((form) => `${external}${element}${form}`),
    ),
  ),
];

/** The parts of a sequence diagram with a font of their own. */
const SEQUENCE_PARTS = ["actor", "message", "note"];

/**
 * The settings inside a section that a diagram cannot set: each font (#426), and the size of the
 * text that prints in the body size. Without them, every part takes the design's. The sizes of
 * other parts, such as the labels of a quadrant chart, stay open. A test checks the list against
 * Mermaid's settings.
 */
export const LOCKED_SETTINGS: readonly string[] = [
  ...SEQUENCE_PARTS.flatMap((part) =>
    ["FontFamily", "FontSize", "Font"].map((setting) => `sequence.${part}${setting}`),
  ),
  ...C4_ELEMENTS.flatMap((part) => [`c4.${part}FontFamily`, `c4.${part}Font`]),
  ...["journey.taskFontFamily", "journey.taskFontSize", "journey.titleFontFamily"],
  ...["timeline.taskFontFamily", "timeline.taskFontSize"],
  ...["usecase.actorFontFamily", "usecase.usecaseFontFamily"],
  "railroad.fontFamily",
];

/** The settings at the top level that a diagram cannot set, besides those Mermaid never takes from one. */
const SECURE = [
  // the design: it comes from the design tokens
  ...["theme", "themeVariables", "fontFamily", "altFontFamily", "fontSize", "darkMode"],
  "layout",
];

/**
 * A length as Mermaid takes it: it ignores one with more than six decimals and draws in 16px, and
 * a token's length in points often has more, such as 9.5pt in pixels.
 */
const pixels = (length: number) => Math.round(length * 10_000) / 10_000;

/** Mermaid's settings for diagrams within `limits`, drawn in `theme`. */
export function mermaidConfig(limits: DiagramLimits, theme: DiagramTheme): InitializeConfig {
  const fontSize = pixels(theme.fontSize);
  return {
    startOnLoad: false,
    securityLevel: "strict",
    // colours as values: an image does not take over the page's CSS variables
    output: { cssVariables: false },
    // renderDiagramBlock checks the byte limit first; a character is at least one byte
    maxTextSize: limits.sourceBytes,
    maxEdges: limits.edges,
    limits: { maxOutputLength: limits.outputBytes },
    theme: "base",
    fontFamily: theme.fontFamily,
    fontSize,
    themeVariables: {
      fontFamily: theme.fontFamily,
      // the body text's size, in the CSS pixels Mermaid measures its labels in
      fontSize: `${String(fontSize)}px`,
      background: theme.page,
      primaryColor: theme.fill,
      // Mermaid derives these from the fill by turning its hue, which gives a coloured design
      // label backgrounds in a foreign colour, such as pink in a green report (#364)
      secondaryColor: theme.fill,
      tertiaryColor: theme.page,
      primaryTextColor: theme.text,
      primaryBorderColor: theme.line,
      lineColor: theme.line,
      textColor: theme.text,
    },
    secure: SECURE,
  };
}
