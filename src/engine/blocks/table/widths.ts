// The width of each column of a printed table, shared out from what its text needs (measure.ts) and
// the room of the block (room.ts), and how many columns are too narrow for their numbers.
import type { BlockRoom } from "../room.ts";
import { FIGURE_EM, type ColumnNeed } from "./measure.ts";

/**
 * The width of a column in figures (measure.ts), as its text needs, within these bounds. A text
 * with a word longer than `most` breaks in any case, so its column gives way down to `broken`
 * before a number or a shorter word breaks.
 */
const WIDTH = { least: 4, broken: 15, most: 30 };

/**
 * Whether a column that needs this much is as wide as a column gets, so more plain text changes
 * nothing. A number or a date is still measured: narrowColumns() counts by the longest.
 */
export const widest = (need: ColumnNeed): boolean => need.least >= WIDTH.most;

/** What a column may print at, in figures: from the least that keeps its numbers whole up. */
interface Bounds {
  /** As `least`, or less in a column of words that break in any case. */
  readonly tight: number;
  /** No word, number or date breaks, within the bounds of a column. */
  readonly least: number;
  readonly most: number;
}

/**
 * `need` within the bounds of a column. A number or a date longer than a column gets, such as a
 * full date with its time, takes the width it needs with `whole`.
 */
function bounded(need: ColumnNeed, whole: boolean): Bounds {
  const within = (figures: number) => Math.min(Math.max(figures, WIDTH.least), WIDTH.most);
  const number = whole ? need.whole : Math.min(need.whole, WIDTH.most);
  const most = Math.max(within(need.most), number);
  const least = Math.max(Math.min(within(need.least), most), number);
  return { tight: widest(need) ? Math.max(WIDTH.broken, number) : least, least, most };
}

const sumOf = (bounds: readonly Bounds[], level: keyof Bounds) =>
  bounds.reduce((sum, bound) => sum + bound[level], 0);

/** The room of `room` in figures: across all columns and the padding of one, at its text size. */
function figuresIn(room: BlockRoom): { across: number; padding: number } {
  const figure = FIGURE_EM * room.textSize;
  return { across: room.width / figure, padding: (2 * room.cellPadding) / figure };
}

/** The least room a column takes with its padding, in figures, so that its numbers stay whole. */
export function leastRoom(need: ColumnNeed, room: BlockRoom, whole = true): number {
  return bounded(need, whole).tight + figuresIn(room).padding;
}

/** The room across all columns, in figures at the text size of `room`. */
export const roomAcross = (room: BlockRoom): number => figuresIn(room).across;

/** The widths between two levels that together fill `across`. */
function between(
  bounds: readonly Bounds[],
  [low, high]: readonly [keyof Bounds, keyof Bounds],
  across: number,
): number[] {
  const least = sumOf(bounds, low);
  const share = (across - least) / (sumOf(bounds, high) - least);
  return bounds.map((bound) => bound[low] + (bound[high] - bound[low]) * share);
}

/**
 * The width of each column in figures. Every column gets its `most` where all of them fit; else
 * every column its `least`, and the room left shared out by what each needs beyond it, so a number,
 * a date or a word never breaks while plain text can wrap instead. Where the `least` of all do not
 * fit, columns of words that break in any case give way next. Only where that is not enough
 * either, every column is short of it, in proportion. The padding of the cells (`.ps-table td` in
 * blocks.css) counts against the room, so a narrow column keeps the room of its text, which a
 * share of the text alone took from it (#447). The figures are measured at the room's text size.
 */
function widthsIn(
  needs: readonly ColumnNeed[],
  room: BlockRoom,
): { widths: number[]; padding: number } {
  const { across: all, padding } = figuresIn(room);
  const across = all - padding * needs.length;
  const whole = needs.map((need) => bounded(need, true));
  // a number that does not fit beside the others even so leaves them the room they need
  const bounds =
    sumOf(whole, "tight") <= across ? whole : needs.map((need) => bounded(need, false));
  if (sumOf(bounds, "most") <= across) return { widths: bounds.map(({ most }) => most), padding };
  if (sumOf(bounds, "least") <= across) {
    return { widths: between(bounds, ["least", "most"], across), padding };
  }
  if (sumOf(bounds, "tight") <= across) {
    return { widths: between(bounds, ["tight", "least"], across), padding };
  }
  return { widths: bounds.map(({ tight }) => tight), padding };
}

/** The share of the room each column prints at, its padding included: together they are 1. */
export function sharesIn(needs: readonly ColumnNeed[], room: BlockRoom): number[] {
  const { widths, padding } = widthsIn(needs, room);
  const sum = widths.reduce((all, width) => all + width + padding, 0);
  return widths.map((width) => (width + padding) / sum);
}

/** What a column may lack before its number counts as broken, in points: the rounding of a share. */
const ROUNDING_PT = 0.1;

/** The width of the text in each column, in points: below 0 where not even its padding fits. */
const textWidths = (needs: readonly ColumnNeed[], room: BlockRoom) =>
  sharesIn(needs, room).map((share) => share * room.width - 2 * room.cellPadding);

/** The columns that print narrower than the longest number or date in them needs, by position. */
export function narrowColumns(needs: readonly ColumnNeed[], room: BlockRoom): number[] {
  const widths = textWidths(needs, room);
  return needs.flatMap(({ whole }, i) => {
    // no smaller text and no part is for a column of words (crampedColumns)
    if (whole === 0) return [];
    return whole * FIGURE_EM * room.textSize > (widths[i] ?? 0) + ROUNDING_PT ? [i] : [];
  });
}

/** How many columns have no room for any text, as in a table of very many columns of words. */
export const crampedColumns = (needs: readonly ColumnNeed[], room: BlockRoom): number =>
  textWidths(needs, room).filter((width) => width + ROUNDING_PT < 0).length;
