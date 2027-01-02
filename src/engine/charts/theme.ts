// The look of a chart, read from the design tokens: colours, the body font, type sizes and line
// widths. Every value that ends up in the SVG comes from here, checked for its form first by the
// checks a diagram shares (tokens/drawing.ts). Lengths become CSS pixels, the unit ECharts lays
// out in; the SVG keeps them, and a CSS pixel prints at 1/96 inch.
import { contrastRatio, MIN_CONTRAST } from "../tokens/contrast.ts";
import { cssValues, type CssValues } from "../tokens/css.ts";
import { resolveTokens, srgb, type TokenGroup } from "../tokens/dtcg.ts";
import { designChecks, itself, type GivenBy, type Refuse } from "../tokens/drawing.ts";
import { aliases, tokens } from "../tokens/generated/default.ts";
import { ChartDesignError, ChartError } from "./limits.ts";

/**
 * The design tokens a chart reads, and a diagram (diagram/theme.ts), as CSS text: the shape of the
 * generated `tokens` constants.
 */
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
    readonly diagram: { readonly border: string };
    readonly chart: Readonly<Record<string, string>> & { readonly negative: string };
  };
  readonly font: {
    readonly family: { readonly body: string };
    readonly size: {
      readonly body: string;
      readonly chart: string;
      readonly h3: string;
      readonly kpi: string;
    };
    readonly weight: { readonly bold: string };
  };
  readonly space: { readonly "3": string; readonly "4": string };
  readonly border: { readonly width: { readonly default: string; readonly strong: string } };
  /** Names the token that gives a value, for the error that refuses it. Without it, each gives its own. */
  readonly givenBy?: GivenBy;
}

/**
 * The design a chart of a report is drawn with: the default design's tokens with the request's in
 * their place, as the stylesheet has them. A default alias the request does not set follows its
 * target, as its `var()` does. chartTheme checks every value it reads. A diagram reads the same
 * design, and `refuse`s a design that cannot be laid over the default one with its own error.
 */
export function chartDesign(tree?: TokenGroup, refuse: Refuse = design): ChartDesign {
  if (tree === undefined) return tokens;
  let values: CssValues;
  try {
    values = cssValues(tree, tokens);
  } catch {
    // such as a group where the default design has a token: `color.accent.hover`
    refuse("The design cannot be laid over the default design, such as a token inside a token.");
  }
  const own = new Set(resolveTokens(tree).map(({ path }) => path.join(".")));
  // the default design's aliases point at tokens that are no aliases themselves
  for (const [path, target] of Object.entries(aliases)) {
    if (!own.has(path)) setValue(values, path, valueAt(values, target));
  }
  return { ...(values as unknown as ChartDesign), givenBy: givenIn(tree) };
}

/**
 * The token of the design `tree` that gives each token its value: an alias leads to its target, one of the
 * default design too where `tree` does not set the token.
 */
export function givenIn(tree: TokenGroup): GivenBy {
  let targets: Map<string, string | undefined> | undefined;
  return (name) => {
    targets ??= new Map(
      resolveTokens(tree).map(({ path, aliasOf }) => [path.join("."), aliasOf?.join(".")]),
    );
    let giver = name;
    for (;;) {
      const target: string | undefined = targets.has(giver) ? targets.get(giver) : aliases[giver];
      if (target === undefined) return giver;
      giver = target;
    }
  };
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

/**
 * The names of the series colours in order: the numbered tokens of `color.chart`, 1 and up.
 * `negative` is the heatmap's, and a design that names others has them ignored.
 */
export const seriesNames = (chart: ChartDesign["color"]["chart"]): string[] =>
  Object.keys(chart)
    .filter((key) => /^[1-9]\d*$/.test(key))
    .sort((a, b) => Number(a) - Number(b));

function readTheme(tokens: ChartDesign): ChartTheme {
  const { color, font, givenBy = itself } = tokens;
  const { colour, pixels, family } = designChecks("a chart", design, givenBy);
  const series = seriesNames(color.chart).map((key) =>
    colour(color.chart[key] ?? "", `color.chart.${key}`),
  );
  if (series.length === 0) design("color.chart has no colours.", "color.chart");
  const bold = Number(font.weight.bold);
  if (!Number.isInteger(bold) || bold < 1 || bold > 1000) {
    const token = givenBy("font.weight.bold");
    design(`${token} must be 1 to 1000.`, token);
  }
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
    fontFamily: family(font.family.body, "font.family.body"),
    bold,
    size: {
      label: pixels(font.size.chart, "font.size.chart"),
      title: pixels(font.size.h3, "font.size.h3"),
      value: pixels(font.size.kpi, "font.size.kpi"),
    },
    stroke: {
      thin: pixels(tokens.border.width.default, "border.width.default"),
      strong: pixels(tokens.border.width.strong, "border.width.strong"),
    },
    gap: {
      small: pixels(tokens.space["3"], "space.3"),
      medium: pixels(tokens.space["4"], "space.4"),
    },
  };
}

/** The colour at `t` (0 to 1) between two six-digit hex colours, mixed as ECharts mixes its scale. */
export function mix(from: string, to: string, t: number): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const parts = [0, 1, 2].map((i) => {
    const value = Math.round(channel(from, i) + (channel(to, i) - channel(from, i)) * t);
    return value.toString(16).padStart(2, "0");
  });
  return `#${parts.join("")}`;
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
 * colours or more. A line of a later round also takes another dash (series.ts).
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
