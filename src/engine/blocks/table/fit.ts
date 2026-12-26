// How a table that is too wide for its room prints: first in smaller text, then, for a block that
// can, with its columns split over several parts, one below the other, each with the first column.
// Only a table whose numbers or dates would break takes either step; words wrap and break as they
// did. What no step helps warns with table-too-wide, and a split with table-split.
import { warning, type Warn } from "../../warnings.ts";
import type { BlockRoom } from "../room.ts";
import type { ColumnNeed } from "./measure.ts";
import { crampedColumns, leastRoom, narrowColumns, roomAcross } from "./widths.ts";

/**
 * The smallest text a table prints in to fit, in points, as the captions of the default design. It
 * is fixed, not the design's `font.size.small`: it says what stays readable on paper, whatever size
 * a design gives its captions. A design whose body is smaller already keeps its size.
 */
const SMALLEST_TEXT_PT = 7.5;

/** The steps from the body's size to the smallest: 0.5 pt each at the default 9.5 pt. */
const STEPS = 4;

/** How a table prints: the size of its text in points, and the columns of each part by position. */
export interface TableFit {
  readonly textSize: number;
  readonly parts: readonly (readonly number[])[];
}

/** What the columns of a table need of its room. */
export interface TableNeeds {
  /** What each column's text needs (measure.ts), in figures of the table's text. */
  readonly widths: readonly ColumnNeed[];
  /**
   * The same in smaller text, where it differs: there every cell prints in the size of the table
   * (`.ps-table-small` in blocks.css), also one a template prints larger, as an invoice's total.
   */
  readonly smallWidths?: readonly ColumnNeed[];
}

/** The text sizes a table may print in, the largest first. */
function sizesFrom(body: number): number[] {
  if (body <= SMALLEST_TEXT_PT) return [body];
  const step = (body - SMALLEST_TEXT_PT) / STEPS;
  return Array.from({ length: STEPS + 1 }, (_, i) => body - i * step);
}

/** What the columns of a part need, by their positions in the table: the total row's label may move. */
type NeedsOf = (part: readonly number[]) => readonly ColumnNeed[];

/**
 * What the first column needs, and each of the others beside it. A pair holds all that a column of a
 * larger part may need: the label of the total row stands in one of the two.
 */
function pairsOf(count: number, needsOf: NeedsOf): (readonly ColumnNeed[])[] {
  return Array.from({ length: count - 1 }, (_, i) => needsOf([0, i + 1]));
}

/**
 * The columns after the first in parts, each as many as fit beside the first in `room`, at least
 * one. A number in the first that is longer than half the room counts only as far as a long number
 * does (WIDTH.most), so on a page it does not leave every other column a part of its own.
 */
function partsIn(pairs: readonly (readonly ColumnNeed[])[], room: BlockRoom): number[][] {
  const across = roomAcross(room);
  const least = (need: ColumnNeed | undefined, whole = true) =>
    need === undefined ? 0 : leastRoom(need, room, whole);
  const whole = Math.max(...pairs.map(([first]) => least(first)));
  const capped = Math.max(...pairs.map(([first]) => least(first, false)));
  const beside = across - (whole > across / 2 ? capped : whole);
  const parts: number[][] = [];
  let left = 0;
  pairs.forEach(([, need], i) => {
    const takes = least(need);
    if (parts.length === 0 || takes > left) {
      parts.push([0]);
      left = beside;
    }
    parts.at(-1)?.push(i + 1);
    left -= takes;
  });
  return parts;
}

/** The columns too narrow for a number in the parts of a fit, each counted once. */
function narrowIn(needsOf: NeedsOf, room: BlockRoom, fit: TableFit): Set<number> {
  const at = { ...room, textSize: fit.textSize };
  return new Set(
    fit.parts.flatMap((part) => narrowColumns(needsOf(part), at).flatMap((i) => part[i] ?? [])),
  );
}

/**
 * The fit of a table split into parts, or undefined where no more of its numbers stay whole than
 * the `narrow` columns of the whole table in the smallest text leave. The parts are as few as that
 * text gives, in the largest text that needs no more of them; `left` counts their narrow columns.
 */
function splitFit(count: number, needsOf: NeedsOf, room: BlockRoom, narrow: number) {
  if (count < 3) return undefined;
  const pairs = pairsOf(count, needsOf);
  const fits = sizesFrom(room.textSize).map((textSize) => ({
    textSize,
    parts: partsIn(pairs, { ...room, textSize }),
  }));
  const fewest = fits.at(-1);
  if (fewest === undefined || fewest.parts.length < 2) return undefined;
  const least = narrowIn(needsOf, room, fewest).size;
  if (least >= narrow) return undefined;
  for (const fit of fits) {
    if (fit.parts.length > fewest.parts.length) continue;
    const left = narrowIn(needsOf, room, fit).size;
    if (left <= least) return { fit, left };
  }
  return undefined;
}

/** The largest text the whole table fits in, or undefined. */
function wholeFit(
  { widths, smallWidths = widths }: TableNeeds,
  room: BlockRoom,
): number | undefined {
  return sizesFrom(room.textSize).find((textSize) => {
    const needs = textSize < room.textSize ? smallWidths : widths;
    return narrowColumns(needs, { ...room, textSize }).length === 0;
  });
}

/** How a block prints in parts. */
interface Splitting {
  /** What the columns of a part need. */
  readonly needsOf: NeedsOf;
  /** The limit the parts would take the report over: the table prints as a whole and says so. */
  readonly over?: string | undefined;
}

/**
 * How a table of columns that need `table` prints in `room`, with its warnings to `warn`. A block
 * without `splitting` cannot print in parts. A room that is a guess changes nothing and warns of
 * nothing.
 */
export function fitTable(
  table: TableNeeds,
  room: BlockRoom,
  splitting: Splitting | undefined,
  warn: Warn | undefined,
): TableFit {
  const { widths, smallWidths = widths } = table;
  const all = [widths.map((_, i) => i)];
  if (room.guessed === true) return { textSize: room.textSize, parts: all };
  const textSize = wholeFit(table, room);
  if (textSize !== undefined) {
    const cramped = crampedColumns(widths, room);
    if (cramped > 0) {
      const message = `The table has more columns than its width holds: ${String(cramped)} have no room for their text.`;
      warn?.(warning("table-too-wide", message));
    }
    return { textSize, parts: all };
  }
  const one = { textSize: Math.min(room.textSize, SMALLEST_TEXT_PT), parts: all };
  const needs = one.textSize < room.textSize ? smallWidths : widths;
  const narrow = narrowIn(() => needs, room, one).size;
  const split = splitting && splitFit(needs.length, splitting.needsOf, room, narrow);
  const over = split && splitting.over;
  const { fit, left } = split && over === undefined ? split : { fit: one, left: narrow };
  warnOf(table, room, { parts: fit.parts.length, narrow: left, over }, warn);
  return fit;
}

/** Warns of a table that prints in parts, and of numbers or dates that may break even so. */
function warnOf(
  table: TableNeeds,
  room: BlockRoom,
  { parts, narrow, over }: { parts: number; narrow: number; over: string | undefined },
  warn: Warn | undefined,
): void {
  const { turned } = room;
  const landscape =
    turned !== undefined && wholeFit(table, { ...room, width: turned }) !== undefined;
  if (parts > 1) {
    const message =
      `The table needs more width than it has, so its columns print in ${String(parts)} parts, ` +
      "one below the other, each with the first column";
    const instead = landscape ? "; a landscape page would hold them side by side." : ".";
    warn?.(warning("table-split", message + instead));
  }
  if (narrow === 0) return;
  const columns =
    narrow === 1
      ? "1 column is narrower than its"
      : `${String(narrow)} columns are narrower than their`;
  const message =
    `The table needs more width than it has: ${columns} longest number or date, which may break ` +
    "across lines";
  const instead = landscape ? "; a landscape page would hold it." : ".";
  const why = over === undefined ? "" : ` Printed in parts, the report would be over ${over}.`;
  warn?.(warning("table-too-wide", message + instead + why));
}
