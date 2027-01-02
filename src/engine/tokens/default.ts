// The default design: the one source of the design tokens that every template falls back to. Edit
// the values here, then run `npm run tokens`: it writes generated/default.css,
// generated/default.ts and the table of docs/reference/design-tokens.md, and a test fails while
// they are stale. Names follow docs/decisions/0012-design-token-names.md. Literal colours and
// lengths belong here and nowhere else (test/repository/literals.test.ts).
//
// Token names are public interface (docs/versioning.md): add new ones freely, but renaming or
// removing one is a break. docs/concepts/design-tokens.md explains the groups.
import type { ContrastUse } from "./contrast.ts";
import type { TokenGroup } from "./dtcg.ts";
import { dimension, srgb } from "./dtcg.ts";

const color = (hex: string) => ({ $type: "color", $value: srgb(hex) }) as const;
const pt = (value: number) => ({ $type: "dimension", $value: dimension(value, "pt") }) as const;
const mm = (value: number) => ({ $type: "dimension", $value: dimension(value, "mm") }) as const;
const family = (...names: string[]) => ({ $type: "fontFamily", $value: names }) as const;
const weight = (value: number) => ({ $type: "fontWeight", $value: value }) as const;
const number = (value: number) => ({ $type: "number", $value: value }) as const;

// A neutral design: white page, one blue accent, Inter, quiet grey lines.
export const defaultTokens = {
  color: {
    accent: color("#2563eb"),
    text: {
      default: color("#111827"),
      muted: color("#6b7280"),
      // every heading and the headings of a table's columns. Only a design that sets it colours them:
      // else each keeps the colour of the text around it (templates/document.ts)
      heading: { $value: "{color.text.default}" },
      "on-accent": color("#ffffff"),
    },
    surface: {
      page: color("#ffffff"),
      subtle: color("#f6f7f9"),
    },
    line: {
      default: color("#e5e7eb"),
      strong: color("#8b929e"),
    },
    // the lines and arrows of a diagram and the borders of its nodes (diagram/theme.ts)
    diagram: {
      border: { $value: "{color.line.strong}" },
    },
    // named as the levels of a problem (decision 0012); a KPI that meets its target or misses it
    // (blocks.css). `warning` comes when a template shows that level
    status: {
      ok: color("#157554"),
      critical: color("#c62828"),
    },
    // the series of a chart, in order: hues that stay apart for the common colour vision
    // deficiencies and in lightness (test/engine/charts/palette.test.ts); a ninth series takes the
    // colours again with a dashed line
    chart: {
      "1": { $value: "{color.accent}" },
      "2": color("#facc15"),
      "3": color("#1e3a8a"),
      "4": color("#a78bfa"),
      "5": color("#ec4899"),
      "6": color("#2dd4bf"),
      "7": color("#115e59"),
      "8": color("#fb923c"),
      // a heatmap's values below 0, when they cross it; far from the accent for the common colour
      // vision deficiencies (src/engine/charts/echarts/heatmap.ts)
      negative: color("#ea580c"),
    },
  },
  font: {
    family: {
      body: family("Inter", "DejaVu Sans", "sans-serif"),
      mono: family("JetBrains Mono", "DejaVu Sans", "monospace"),
    },
    size: {
      // the smallest text: captions, a KPI's label, the page's header and number
      small: pt(7.5),
      // a chart's labels, axes and legend, drawn at the width of its column (charts/theme.ts)
      chart: pt(7.5),
      code: pt(8),
      body: pt(9.5),
      h3: pt(10.5),
      h2: pt(13),
      kpi: pt(17),
      h1: pt(20),
      cover: pt(28),
    },
    // the weight of headings and labels; other text keeps the normal weight
    weight: {
      bold: weight(700),
    },
    "line-height": {
      body: number(1.45),
      heading: number(1.2),
    },
  },
  // one scale for every gap, padding and margin inside the page, from small to large
  space: {
    "1": pt(1.5),
    "2": pt(2),
    "3": pt(4),
    "4": pt(8),
    "5": pt(14),
    "6": pt(28),
  },
  border: {
    width: {
      default: pt(0.5),
      strong: pt(2),
    },
    radius: pt(3),
  },
  // the printed sheet: A4 portrait, with inside and outside margins for double-sided printing
  page: {
    width: mm(210),
    height: mm(297),
    margin: {
      top: mm(22),
      bottom: mm(20),
      inside: mm(20),
      outside: mm(20),
    },
  },
  // the frame a cover's logo keeps its proportions in
  logo: {
    width: mm(60),
    height: mm(18),
  },
} satisfies TokenGroup;

/**
 * The colour pairs the default templates put together, and what each pair carries. The contrast
 * test checks each against MIN_CONTRAST. A template that puts two colours together adds the pair
 * here.
 */
export const contrastPairs: readonly { fore: string; back: string; use: ContrastUse }[] = [
  { fore: "color.text.default", back: "color.surface.page", use: "text" },
  { fore: "color.text.default", back: "color.surface.subtle", use: "text" },
  { fore: "color.text.muted", back: "color.surface.page", use: "text" },
  { fore: "color.text.muted", back: "color.surface.subtle", use: "text" },
  { fore: "color.text.heading", back: "color.surface.page", use: "text" },
  { fore: "color.accent", back: "color.surface.page", use: "text" },
  { fore: "color.accent", back: "color.surface.subtle", use: "text" },
  { fore: "color.text.on-accent", back: "color.accent", use: "text" },
  { fore: "color.status.ok", back: "color.surface.page", use: "text" },
  { fore: "color.status.critical", back: "color.surface.page", use: "text" },
  { fore: "color.line.strong", back: "color.surface.page", use: "graphic" },
  { fore: "color.diagram.border", back: "color.surface.page", use: "graphic" },
  { fore: "color.chart.negative", back: "color.surface.page", use: "graphic" },
];

/**
 * The colour tokens without a contrast pair, each with its reason. The contrast test fails on a
 * colour token that is in neither list.
 */
export const withoutContrastPair: Readonly<Record<string, string>> = {
  "color.line.default": "a hairline between rows; it carries no meaning of its own",
  ...Object.fromEntries(
    ["1", "2", "3", "4", "5", "6", "7", "8"].map((n) => [
      `color.chart.${n}`,
      "a chart series, named by its legend or label; a chart outlines a fill or a line under 3:1 against the page in color.line.strong (src/engine/charts/theme.ts)",
    ]),
  ),
};
