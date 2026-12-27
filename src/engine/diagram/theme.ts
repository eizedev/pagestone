// The look of a diagram, read from the report's design tokens: the colours and the font Mermaid
// draws with (pdf/chromium/mermaid-config.ts). Each value is checked as a chart checks it
// (tokens/drawing.ts), since it goes into the diagram's SVG; a diagram's own directives cannot
// change it.
import { chartDesign, mix, seriesNames, type ChartDesign } from "../charts/theme.ts";
import { contrastRatio, MIN_CONTRAST } from "../tokens/contrast.ts";
import { srgb, type TokenGroup } from "../tokens/dtcg.ts";
import { designChecks } from "../tokens/drawing.ts";
import { tokens } from "../tokens/generated/default.ts";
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
  /** The slices of a pie: `color.chart.1` and on, in a shade closer to the page's. */
  readonly slices: readonly string[];
  /** The share written on a slice: the text colour, or a stronger one where that does not read. */
  readonly sliceText: string;
  /** The bars and lines of an xychart: `color.chart.1` and on, each clear against the page. */
  readonly series: readonly string[];
  /** The body font as a CSS font family list: `font.family.body`. */
  readonly fontFamily: string;
  /** The body text's size: `font.size.body`. */
  readonly fontSize: number;
}

function refuse(message: string, token?: string): never {
  throw new DiagramDesignError(message, token);
}

const { colour, pixels, family } = designChecks("a diagram", refuse);

/** The colours Mermaid takes for the slices of a pie; a slice after the last starts again. */
const SLICES = 12;

/** How much of a series colour a slice keeps on the page's: less in every second round of colours. */
const SLICE_SHARES = [0.45, 0.25] as const;

const contrast = (a: string, b: string) => contrastRatio(srgb(a), srgb(b));

/** The first of `from` mixed into `to` in steps of a tenth of the way that `fits`, up to `most`. */
function mixUntil(from: string, to: string, fits: (mixed: string) => boolean, most = 1) {
  const steps = Array.from({ length: 11 }, (_, i) => i / 10).filter((step) => step <= most);
  return steps.map((step) => mix(from, to, step)).find(fits);
}

/**
 * The series colours of the design. A chart refuses one with alpha, but a diagram shows it as it
 * looks on the page: a design with one has to keep its flowcharts, which use none of them. For the
 * same reason a token that is no colour is left out, and a design with no other takes the default
 * design's.
 */
function seriesOn(page: string, chart: ChartDesign["color"]["chart"]): string[] {
  const colours = seriesNames(chart).flatMap((name) => {
    const [, solid, alpha = "ff"] = /^(#[0-9a-f]{6})([0-9a-f]{2})?$/i.exec(chart[name] ?? "") ?? [];
    return solid === undefined ? [] : [mix(page, solid, parseInt(alpha, 16) / 255)];
  });
  return colours.length > 0 ? colours : seriesOn(page, tokens.color.chart);
}

/**
 * The colours of a pie's slices, closer to the page's than the series' own, and of the share
 * Mermaid writes on each, one colour for all. A slice moves up to halfway to the page's colour
 * until the text colour reads on it. Any farther it would vanish, so for a paler text colour the
 * slices stay, and the shares take the default design's text or page colour, whichever is farther
 * from this page.
 */
function pieColours(series: readonly string[], page: string, text: string) {
  const shades = Array.from({ length: SLICES }, (_, i) => {
    const share = SLICE_SHARES[Math.floor(i / series.length) % 2] ?? SLICE_SHARES[0];
    return mix(page, series[i % series.length] ?? page, share);
  });
  const reading = (ink: string, most?: number) =>
    shades.map((shade) =>
      mixUntil(shade, page, (fill) => contrast(ink, fill) >= MIN_CONTRAST.text, most),
    );
  const own = reading(text, 0.5);
  if (own.every((slice) => slice !== undefined)) return { slices: own, sliceText: text };
  const { text: dark, surface: light } = tokens.color;
  const strong =
    contrast(dark.default, page) >= contrast(light.page, page) ? dark.default : light.page;
  return { slices: reading(strong).map((slice) => slice ?? page), sliceText: strong };
}

/** How far two colours are apart, as the distance of their channels. */
function distance(a: string, b: string): number {
  const [from, to] = [srgb(a).components, srgb(b).components];
  return Math.hypot(...from.map((channel, i) => channel - (to[i] ?? 0)));
}

/**
 * The colours of an xychart's bars and lines. Mermaid draws a line two pixels wide without an
 * outline, so none may be weak on the page: those that stand out come first, as they are, then the
 * others, mixed with the text colour until they do. The second colour is the one farthest from the
 * first, since a chart of bars often has one line, which runs across them.
 */
function plotColours(series: readonly string[], page: string, text: string): string[] {
  const clear = (colour: string) => contrast(colour, page) >= MIN_CONTRAST.graphic;
  const weak = series.filter((colour) => !clear(colour));
  const [first, ...others] = series.filter(clear);
  const toned = weak.map((colour) => mixUntil(colour, text, clear) ?? text);
  if (first === undefined) return toned;
  const second = others.toSorted((a, b) => distance(b, first) - distance(a, first)).slice(0, 1);
  return [first, ...second, ...others.filter((colour) => !second.includes(colour)), ...toned];
}

/**
 * The diagram theme of a design, the default design without one, or a DiagramDesignError for a
 * value a diagram cannot use.
 */
export function diagramTheme(tree?: TokenGroup): DiagramTheme {
  const { color, font } = chartDesign(tree, refuse);
  const page = colour(color.surface.page, "color.surface.page");
  const text = colour(color.text.default, "color.text.default");
  const series = seriesOn(page, color.chart);
  return {
    page,
    fill: colour(color.surface.subtle, "color.surface.subtle"),
    text,
    line: colour(color.line.strong, "color.line.strong"),
    ...pieColours(series, page, text),
    series: plotColours(series, page, text),
    fontFamily: family(font.family.body, "font.family.body"),
    fontSize: pixels(font.size.body, "font.size.body"),
  };
}
