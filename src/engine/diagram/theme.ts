// The look of a diagram, read from the report's design tokens: the colours and the font Mermaid
// draws with (pdf/chromium/mermaid-config.ts). Each value is checked as a chart checks it
// (tokens/drawing.ts), since it goes into the diagram's SVG; a diagram's own directives cannot
// change it.
import { chartDesign, givenBy, mix, seriesNames, type ChartDesign } from "../charts/theme.ts";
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
  /** Lines, arrows and the borders of nodes: `color.diagram.border`. */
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

/** The shares a slice of a later round chooses from when its own shade would not stand apart. */
const OTHER_SHARES = [0.35, 0.6, 0.8, 1] as const;

/** The least `distance` at which a reader still tells two slices apart. */
const APART = 0.043;

const contrast = (a: string, b: string) => contrastRatio(srgb(a), srgb(b));

/** The share of red, green and blue in how bright a colour looks, by which `distance` weighs them. */
const WEIGHTS = [0.3, 0.59, 0.11] as const;

/** How far two colours are apart for the eye, roughly: the distance of their weighted channels. */
function distance(a: string, b: string): number {
  const [from, to] = [srgb(a).components, srgb(b).components];
  return Math.hypot(
    ...WEIGHTS.map((weight, i) => Math.sqrt(weight) * ((from[i] ?? 0) - (to[i] ?? 0))),
  );
}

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
 * The colours of a pie's slices on which `ink` reads, undefined for one that would have to move
 * more than `most` of the way to the page's colour. On a dark page the paler blue of the second
 * round can look like the dark blue of an earlier slice. So in that round, a slice that would not
 * stand apart from the page and all slices before it takes the shade that does so most, of any
 * colour of the design, if there is one. From the third round on, which only a design with few
 * colours has, the slices look like those of the first two.
 */
function slicesFor(series: readonly string[], page: string, ink: string, most?: number) {
  const reads = (fill: string) => contrast(ink, fill) >= MIN_CONTRAST.text;
  const shade = (colour: string, share: number) =>
    mixUntil(mix(page, colour, share), page, reads, most);
  const spare = series.flatMap((colour) =>
    OTHER_SHARES.flatMap((share) => shade(colour, share) ?? []),
  );
  const taken = [page];
  const room = (fill: string) => Math.min(...taken.map((other) => distance(fill, other)));
  const farthest = (best: string, next: string) => (room(next) > room(best) ? next : best);
  return Array.from({ length: SLICES }, (_, i) => {
    const round = Math.floor(i / series.length);
    const own = shade(
      series[i % series.length] ?? page,
      SLICE_SHARES[round % 2] ?? SLICE_SHARES[0],
    );
    if (own === undefined) return undefined;
    const other = round !== 1 || room(own) >= APART ? own : spare.reduce(farthest, own);
    const slice = room(other) >= APART ? other : own;
    taken.push(slice);
    return slice;
  });
}

/**
 * The colours of a pie's slices, closer to the page's than the series' own, and of the share
 * Mermaid writes on each, one colour for all. A slice moves up to halfway to the page's colour
 * until the text colour reads on it. Any farther it would vanish, so for a paler text colour the
 * slices stay, and the shares take the default design's text or page colour, whichever is farther
 * from this page.
 */
function pieColours(series: readonly string[], page: string, text: string) {
  const own = slicesFor(series, page, text, 0.5);
  if (own.every((slice) => slice !== undefined)) return { slices: own, sliceText: text };
  const { text: dark, surface: light } = tokens.color;
  const strong =
    contrast(dark.default, page) >= contrast(light.page, page) ? dark.default : light.page;
  const slices = slicesFor(series, page, strong).map((slice) => slice ?? page);
  return { slices, sliceText: strong };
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
    line: colour(color.diagram.border, givenBy(tree, "color.diagram.border")),
    ...pieColours(series, page, text),
    series: plotColours(series, page, text),
    fontFamily: family(font.family.body, "font.family.body"),
    fontSize: pixels(font.size.body, "font.size.body"),
  };
}
