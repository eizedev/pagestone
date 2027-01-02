// The room a template's page gives the rows of a table, read from the design's tokens, for the print
// budget's count of pages before layout (budget.ts). A row of a table (blocks.css) that prints text
// holds at least one line of the table's text, in the body's size or smaller (table/fit.ts), and its
// padding above and below; a border, a second line or a wider font only make it higher. A row whose cells are all empty holds no line, and
// printTable does not count it. The report's other blocks are not counted, so the count is a floor.
import type { PageRoom } from "../budget.ts";
import { roomOf, type BlockRoom } from "../blocks/room.ts";
import type { TokenDocument } from "../schema/types.ts";
import { defaultLength, defaultNumber } from "../tokens/defaults.ts";
import { resolveTokens } from "../tokens/dtcg.ts";
import { points, type DimensionValue } from "../tokens/values.ts";

/** The page a template prints on: the design's, or the design's turned (report-landscape). */
export type TemplatePage = "portrait" | "landscape";

/** A template's page turned. */
export const turnedFrom = (page: TemplatePage | undefined): TemplatePage =>
  page === "landscape" ? "portrait" : "landscape";

/**
 * Below the row the tokens make, for the rounding of a layout: Chromium places rows on a grid of
 * 1/64 of a CSS pixel, 0.012 pt, and a row of the default design is 18.3 pt high.
 */
const ROUNDING = 0.99;

/** The lengths and numbers a page room reads, as they print: the request's where it has one. */
function tokenValues(tokens: TokenDocument | undefined) {
  const own = new Map<string, number>();
  for (const { path, type, value } of tokens === undefined ? [] : resolveTokens(tokens.tokens)) {
    if (type === "dimension") own.set(path.join("."), points(value as DimensionValue));
    if (type === "number") own.set(path.join("."), value as number);
  }
  return {
    length: (name: string) => own.get(name) ?? defaultLength(name),
    number: (name: string) => own.get(name) ?? defaultNumber(name),
  };
}

/** The lengths of the design `tokens` in points, each by its name, as they print. */
export const tokenLengths = (tokens: TokenDocument | undefined) => tokenValues(tokens).length;

/** Which way a template's page really lies: a design's own page may be wider than it is high. */
export function pageLies(tokens: TokenDocument | undefined, page: TemplatePage): TemplatePage {
  const { length } = tokenValues(tokens);
  return length("page.width") > length("page.height") ? turnedFrom(page) : page;
}

/**
 * The room of the page a template prints on, with the template's design. Its
 * height is always above 0: a page the design leaves none counts as high as a row.
 */
export function pageRoom(tokens: TokenDocument | undefined, page: TemplatePage): PageRoom {
  const { length, number } = tokenValues(tokens);
  const side = page === "portrait" ? "page.height" : "page.width";
  const inside = length(side) - length("page.margin.top") - length("page.margin.bottom");
  const lineHeight = number("font.line-height.body");
  const line = length("font.size.body") * lineHeight;
  const row = (line + 2 * length("space.2")) * ROUNDING;
  return {
    height: inside > 0 ? inside : Math.max(row, 1),
    row,
    lineHeight: lineHeight * ROUNDING,
  };
}

/**
 * The width the blocks of a template's page print in, with the template's design (blocks/room.ts). A
 * template that names no page may print on any: its room is a portrait page's, as a guess.
 */
export function blockRoom(
  tokens: TokenDocument | undefined,
  page: TemplatePage | undefined,
  totalSizeToken?: string,
): BlockRoom {
  const { length } = tokenValues(tokens);
  return {
    ...roomOf(length, page ?? "portrait"),
    ...(page === undefined ? { guessed: true } : {}),
    ...(totalSizeToken === undefined ? {} : { lineItemsTotalSize: length(totalSizeToken) }),
  };
}
