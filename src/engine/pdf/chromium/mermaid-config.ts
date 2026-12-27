// Mermaid's settings for every diagram: its strict security level and the look of the report's
// design tokens (diagram/theme.ts). A diagram can carry settings of its own, in a `%%{init}%%`
// directive or in front matter. Mermaid drops from them the keys only a host may set, such as the
// security level and the limits, and those named in `secure`, but `secure` reaches only the top
// level. LOCKED_SETTINGS names the settings inside a section, such as `sequence.actorFontSize`,
// that the drawing page drops as well (mermaid-page.ts). So a diagram cannot loosen the security
// level or change the design.
import type { ExtensionPlugin, InitializeConfig } from "mermaid";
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

/** The parts of a railroad diagram with colours of their own. */
const RAILROAD_COLOURS = [
  ...["terminal", "nonTerminal", "comment"].flatMap((part) =>
    ["Fill", "Stroke", "TextColor"].map((colour) => `${part}${colour}`),
  ),
  ...["specialFill", "specialStroke", "lineColor", "markerFill", "ruleNameColor"],
];

/**
 * The settings inside a section that a diagram cannot set: each font (#426), and the sizes and
 * colours that come from the design. Without them, every part takes the design's. What Mermaid
 * fixes itself, such as the size of a quadrant chart's labels or the colours of a C4 diagram, stays
 * open. A test checks the list against Mermaid's settings.
 */
export const LOCKED_SETTINGS: readonly string[] = [
  ...SEQUENCE_PARTS.flatMap((part) =>
    ["FontFamily", "FontSize", "Font"].map((setting) => `sequence.${part}${setting}`),
  ),
  ...C4_ELEMENTS.flatMap((part) => [`c4.${part}FontFamily`, `c4.${part}Font`]),
  ...["journey.taskFontFamily", "journey.taskFontSize", "journey.titleFontFamily"],
  ...["journey.sectionColours", "journey.titleColor", "journey.titleFontSize"],
  ...["timeline.taskFontFamily", "timeline.taskFontSize"],
  ...["usecase.actorFontFamily", "usecase.usecaseFontFamily"],
  ...["railroad.fontFamily", "railroad.fontSize"],
  ...RAILROAD_COLOURS.map((colour) => `railroad.${colour}`),
];

/**
 * The start of the drawing page's plugin, which makes Mermaid drop `settings` from a diagram: they
 * move to a key of our own that no diagram may set, since Mermaid's own list of such keys does not
 * reach into sections.
 */
export const locksOf = (settings: readonly string[]) =>
  ({
    kind: "extension",
    id: "design",
    config: {
      id: "design",
      keys: { design: "open" },
      secure: ["design"],
      aliases: settings.map((from) => ({ from, to: "design.locked" })),
    },
  }) satisfies ExtensionPlugin;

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

/**
 * The colours of the two kinds that show series, which Mermaid does not take from the variables of
 * the other kinds: the slices of a pie, parted by the page's colour, and the bars and lines of an
 * xychart. A value inside a bar takes the page's colour, against which each series colour is clear.
 */
const seriesVariables = ({ page, text, slices, sliceText, series }: DiagramTheme) => ({
  ...Object.fromEntries(slices.map((colour, i) => [`pie${String(i + 1)}`, colour])),
  pieSectionTextColor: sliceText,
  pieOpacity: "1",
  pieStrokeColor: page,
  pieOuterStrokeWidth: "0",
  xyChart: {
    plotColorPalette: series.join(","),
    dataLabelColor: page,
    dataLabelOutsideColor: text,
  },
});

/** Mermaid's settings for diagrams within `limits`, drawn in `theme`. */
export function mermaidConfig(limits: DiagramLimits, theme: DiagramTheme): InitializeConfig {
  const fontSize = pixels(theme.fontSize);
  return {
    startOnLoad: false,
    securityLevel: "strict",
    // no scheme is a link's: Mermaid draws what a link is on and says that it left the address out.
    // Only a relative address still makes a link (drawInPage in mermaid-page.ts)
    linkSchemes: [],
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
      ...seriesVariables(theme),
    },
    secure: SECURE,
  };
}
