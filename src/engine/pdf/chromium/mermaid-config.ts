// Mermaid's settings for every diagram: its strictest security level, no HTML in labels, and the
// look of the report's design tokens (diagram/theme.ts). A diagram can carry settings of its own,
// in a `%%{init}%%` directive or in front matter; Mermaid drops each key named in `secure` from
// them, at any depth, so a diagram cannot loosen the security level, bring HTML labels or CSS, or
// change the design.
import type { MermaidConfig } from "mermaid";
import type { DiagramLimits } from "../../diagram/limits.ts";
import type { DiagramTheme } from "../../diagram/theme.ts";

/**
 * The font family settings of single kinds of diagram, by the key of their section, such as the
 * people of a C4 diagram. Mermaid's defaults for some of them name a font of the machine, so each
 * takes the design's font, and a diagram cannot set one of its own (#426). A test checks them
 * against Mermaid's config type.
 */
const FONT_FAMILIES = {
  sequence: ["actorFontFamily", "messageFontFamily", "noteFontFamily"],
  journey: ["taskFontFamily", "titleFontFamily"],
  timeline: ["taskFontFamily"],
  // each kind of element of a C4 diagram, with its external, database and queue forms
  c4: [
    ...["boundaryFontFamily", "messageFontFamily", "personFontFamily", "external_personFontFamily"],
    ...["system", "container", "component"].flatMap((element) =>
      ["", "external_"].flatMap((external) =>
        ["", "_db", "_queue"].map((form) => `${external}${element}${form}FontFamily`),
      ),
    ),
  ],
  usecase: ["actorFontFamily", "usecaseFontFamily"],
} as const;

/** The sections of Mermaid's settings with each font family setting at `fontFamily`. */
function fontFamilies(fontFamily: string): MermaidConfig {
  const sections = Object.entries(FONT_FAMILIES).map(([section, keys]) => [
    section,
    Object.fromEntries(keys.map((key) => [key, fontFamily])),
  ]);
  return Object.fromEntries(sections) as MermaidConfig;
}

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
  ...new Set(Object.values(FONT_FAMILIES).flat()),
  // the same drawing for the same request: random looks and ids stay fixed
  ...["look", "handDrawnSeed", "deterministicIds", "deterministicIDSeed", "layout"],
  // text in a <foreignObject>, which the SVG check refuses
  "textPlacement",
  // markers addressed through the page's own address, which the SVG check refuses
  "arrowMarkerAbsolute",
];

/** Mermaid's settings for diagrams within `limits`, drawn in `theme`. */
export function mermaidConfig(limits: DiagramLimits, theme: DiagramTheme): MermaidConfig {
  const fonts = fontFamilies(theme.fontFamily);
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
    fontFamily: theme.fontFamily,
    ...fonts,
    // the body text's size for the kinds that take it from here, such as the actors, messages and
    // notes of a sequence diagram, which Mermaid would draw in 16px (#426)
    fontSize: theme.fontSize,
    themeVariables: {
      fontFamily: theme.fontFamily,
      // the body text's size, in the CSS pixels Mermaid measures its labels in
      fontSize: `${String(theme.fontSize)}px`,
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
    // a journey's text as SVG text, not in a <foreignObject>, Mermaid's default
    journey: { ...fonts.journey, textPlacement: "tspan" },
    // and in the design's text colour: Mermaid writes its sections and tasks in white, which does
    // not show on the design's fill, and its setting for that colour does not reach the drawing
    themeCSS: `text.journey-section, text.task { fill: ${theme.text}; }`,
    secure: SECURE,
  };
}
