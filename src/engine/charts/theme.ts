// The look of a chart, read from the design tokens: colours, the body font, type sizes and line
// widths. Every value that ends up in the SVG comes from here, checked for its form first: a
// design is input, and only a plain colour or a plain font name goes into the chart's SVG
// attributes. Lengths become CSS pixels, the unit
// ECharts lays out in; the SVG keeps them, and a CSS pixel prints at 1/96 inch.
import { contrastRatio, MIN_CONTRAST } from "../tokens/contrast.ts";
import { cssValues, type CssValues } from "../tokens/css.ts";
import { resolveTokens, srgb, type TokenGroup } from "../tokens/dtcg.ts";
import { aliases, tokens } from "../tokens/generated/default.ts";
import { cssPixels, type DimensionUnit } from "../tokens/values.ts";
import { ChartDesignError, ChartError } from "./limits.ts";

/** The design tokens a chart reads, as CSS text: the shape of the generated `tokens` constants. */
export interface ChartDesign {
  readonly color: {
    readonly accent: string;
    readonly text: {
      readonly default: string;
      readonly muted: string;
      readonly "on-accent": string;
    };
    readonly surface: { readonly page: string; readonly subtle: string };
    readonly line: { readonly default: string; readonly strong: string };
    readonly chart: Readonly<Record<string, string>> & { readonly negative: string };
  };
  readonly font: {
    readonly family: { readonly body: string };
    readonly size: { readonly chart: string; readonly h3: string; readonly kpi: string };
    readonly weight: { readonly bold: string };
  };
  readonly space: { readonly "3": string; readonly "4": string };
  readonly border: { readonly width: string; readonly "width-strong": string };
}

/**
 * The design a chart of a report is drawn with: the default design's tokens with the request's in
 * their place, as the stylesheet has them. A default alias the request does not set follows its
 * target, as its `var()` does. chartTheme checks every value it reads.
 */
export function chartDesign(tree?: TokenGroup): ChartDesign {
  if (tree === undefined) return tokens;
  let values: CssValues;
  try {
    values = cssValues(tree, tokens);
  } catch {
    // such as a group where the default design has a token: `color.accent.hover`
    design("The design cannot be laid over the default design, such as a token inside a token.");
  }
  const own = new Set(resolveTokens(tree).map(({ path }) => path.join(".")));
  // the default design's aliases point at tokens that are no aliases themselves
  for (const [path, target] of Object.entries(aliases)) {
    if (!own.has(path)) setValue(values, path, valueAt(values, target));
  }
  return values as unknown as ChartDesign;
}

/** The text at a dotted path of nested values, or "" where there is none. */
function valueAt(values: CssValues, path: string): string {
  let node: CssValues | string | undefined = values;
  for (const name of path.split(".")) node = typeof node === "object" ? node[name] : undefined;
  return typeof node === "string" ? node : "";
}

/** Sets the text at a dotted path of nested values whose groups exist. */
function setValue(values: CssValues, path: string, text: string): void {
  const names = path.split(".");
  let group: CssValues | string | undefined = values;
  for (const name of names.slice(0, -1))
    group = typeof group === "object" ? group[name] : undefined;
  if (typeof group === "object") group[names.at(-1) ?? ""] = text;
}

/** The values a chart is drawn with: colours as six-digit hex, lengths in CSS pixels. */
export interface ChartTheme {
  readonly page: string;
  readonly subtle: string;
  readonly text: string;
  readonly muted: string;
  readonly onAccent: string;
  readonly accent: string;
  /** A heatmap's values below 0, where they cross it; the accent takes those above. */
  readonly negative: string;
  readonly line: string;
  readonly lineStrong: string;
  /** The series colours in order; a series after the last starts again at the first. */
  readonly series: readonly string[];
  /** The body font as a CSS font family list, each name checked and quoted. */
  readonly fontFamily: string;
  readonly bold: number;
  readonly size: { readonly label: number; readonly title: number; readonly value: number };
  readonly stroke: { readonly thin: number; readonly strong: number };
  readonly gap: { readonly small: number; readonly medium: number };
}

/** A ChartDesignError at the token `name`, such as `color.chart.1`, or at the design as a whole. */
function design(message: string, name?: string): never {
  throw new ChartDesignError(message, name);
}

const HEX = /^#[0-9a-f]{6}$/i;
// a colour with alpha below 1, as tokens/css.ts writes it
const SEE_THROUGH = /^#[0-9a-f]{8}$/i;

/**
 * A colour as six-digit hex. A chart refuses one with alpha: the contrast of a mark's outline and
 * of a label on a fill (outline, textOn) cannot be judged for a fill the page shows through.
 */
function colour(value: unknown, name: string): string {
  if (typeof value === "string" && HEX.test(value)) return value.toLowerCase();
  if (typeof value === "string" && SEE_THROUGH.test(value))
    design(`${name} has an alpha below 1: a chart needs opaque colours.`, name);
  return design(`${name} is not a colour a chart can use.`, name);
}

/** The largest length a chart takes from a token, in CSS pixels: far more than a page needs. */
const MOST_PX = 1000;

function pixels(value: unknown, name: string): number {
  const match =
    typeof value !== "string" ? null : /^(\d{1,4}(?:\.\d{1,4})?)(px|pt|mm)$/.exec(value);
  const px = match
    ? cssPixels({ value: Number(match[1]), unit: match[2] as DimensionUnit })
    : Infinity;
  return px <= MOST_PX
    ? px
    : design(`${name} must be a length in px, pt or mm, up to ${String(MOST_PX)}px.`, name);
}

/** The longest font family list a chart takes: it is repeated into every text of the SVG. */
const MOST_FAMILY_LENGTH = 200;

const GENERIC = new Set(["serif", "sans-serif", "monospace", "system-ui", "cursive", "fantasy"]);

/**
 * A font family list in CSS, with each name checked: letters, digits, spaces, `_` and `-` only.
 * Names are quoted with single quotes, so the list fits into a double-quoted SVG attribute.
 */
function family(value: unknown): string {
  const token = "font.family.body";
  if (typeof value !== "string") return design(`${token} must be text.`, token);
  if (value.length > MOST_FAMILY_LENGTH) design(`${token} is too long for a chart.`, token);
  return value
    .split(",")
    .map((part) => part.trim().replace(/^(["'])(.*)\1$/, "$2"))
    .map((name) => {
      if (!/^[A-Za-z0-9][A-Za-z0-9 _-]*$/.test(name))
        design(`${token} has a font name a chart cannot use.`, token);
      return GENERIC.has(name) ? name : `'${name}'`;
    })
    .join(", ");
}

/**
 * The chart theme of a design, or a ChartError (chart-design) for a value it cannot use or a token
 * it needs and does not find.
 */
export function chartTheme(tokens: ChartDesign): ChartTheme {
  try {
    return readTheme(tokens);
  } catch (error) {
    if (error instanceof ChartError) throw error;
    return design("The design lacks a token a chart needs.");
  }
}

function readTheme(tokens: ChartDesign): ChartTheme {
  const { color, font } = tokens;
  // the series colours are the numbered tokens, 1 and up; `negative` is the heatmap's, and a design
  // that names others has them ignored
  const series = Object.keys(color.chart)
    .filter((key) => /^[1-9]\d*$/.test(key))
    .sort((a, b) => Number(a) - Number(b))
    .map((key) => colour(color.chart[key] ?? "", `color.chart.${key}`));
  if (series.length === 0) design("color.chart has no colours.", "color.chart");
  const bold = Number(font.weight.bold);
  if (!Number.isInteger(bold) || bold < 1 || bold > 1000)
    design("font.weight.bold must be 1 to 1000.", "font.weight.bold");
  return {
    page: colour(color.surface.page, "color.surface.page"),
    subtle: colour(color.surface.subtle, "color.surface.subtle"),
    text: colour(color.text.default, "color.text.default"),
    muted: colour(color.text.muted, "color.text.muted"),
    onAccent: colour(color.text["on-accent"], "color.text.on-accent"),
    accent: colour(color.accent, "color.accent"),
    negative: colour(color.chart.negative, "color.chart.negative"),
    line: colour(color.line.default, "color.line.default"),
    lineStrong: colour(color.line.strong, "color.line.strong"),
    series,
    fontFamily: family(font.family.body),
    bold,
    size: {
      label: pixels(font.size.chart, "font.size.chart"),
      title: pixels(font.size.h3, "font.size.h3"),
      value: pixels(font.size.kpi, "font.size.kpi"),
    },
    stroke: {
      thin: pixels(tokens.border.width, "border.width"),
      strong: pixels(tokens.border["width-strong"], "border.width-strong"),
    },
    gap: {
      small: pixels(tokens.space["3"], "space.3"),
      medium: pixels(tokens.space["4"], "space.4"),
    },
  };
}

/** The colour of series `index`, counted from 0; the colours repeat after the last. */
export function seriesColour(theme: ChartTheme, index: number): string {
  return theme.series[index % theme.series.length] ?? theme.accent;
}

/** The marker shapes of a line chart's points, one per series in turn. */
const SYMBOLS = ["circle", "rect", "triangle", "diamond"] as const;

/**
 * How series `index` is told apart beyond its colour, which repeats after the last: the round of
 * colours it is in, from 0, and its marker shape. The shapes take turns, one step further in each
 * round, so series that share a colour differ in shape for four rounds: up to 24 series with six
 * colours or more. A line of a later round also takes another dash (cartesian.ts).
 */
export function seriesMark(
  theme: ChartTheme,
  index: number,
): { symbol: (typeof SYMBOLS)[number]; round: number } {
  const count = theme.series.length;
  const round = Math.floor(index / count);
  return { symbol: SYMBOLS[((index % count) + round) % SYMBOLS.length] ?? "circle", round };
}

/**
 * The outline of a filled mark (a bar, a slice, a point) in `fill`: none when the fill stands out
 * from the page by 3:1 (WCAG 2.2, 1.4.11), otherwise a thin line in color.line.strong, which does.
 */
export function outline(
  theme: ChartTheme,
  fill: string,
): { borderColor: string; borderWidth: number } {
  const enough = contrastRatio(srgb(fill), srgb(theme.page)) >= MIN_CONTRAST.graphic;
  return {
    borderColor: enough ? fill : theme.lineStrong,
    borderWidth: enough ? 0 : theme.stroke.thin,
  };
}

/** The text colour for a label on `fill`: the default text or the text on the accent, whichever stands out more. */
export function textOn(theme: ChartTheme, fill: string): string {
  const back = srgb(fill);
  const dark = contrastRatio(srgb(theme.text), back);
  return dark >= contrastRatio(srgb(theme.onAccent), back) ? theme.text : theme.onAccent;
}
