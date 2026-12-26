// How a table that is too wide for its room prints: first in smaller text, then, for a block that
// can, with its columns split over several parts, one below the other, each with the first column.
// Only a table whose numbers or dates would break takes either step; words wrap and break as they
// did. What no step helps warns with table-too-wide, and a split with table-split.
import { warning, type Warn } from "../../warnings.ts";
import type { BlockRoom } from "../room.ts";
import type { ColumnNeed } from "./measure.ts";
import { leastRoom, narrowColumns, roomAcross } from "./widths.ts";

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

/** The text sizes a table may print in, the largest first. */
function sizesFrom(body: number): number[] {
  if (body <= SMALLEST_TEXT_PT) return [body];
  const step = (body - SMALLEST_TEXT_PT) / STEPS;
  return Array.from({ length: STEPS + 1 }, (_, i) => body - i * step);
}

/** `needs` at the positions of `part`. */
const needsOf = (needs: readonly ColumnNeed[], part: readonly number[]) =>
  part.flatMap((i) => needs[i] ?? []);

/**
 * The columns after the first in parts, each as many as fit beside the first in `room`, at least
 * one. A number in the first that is longer than half the room counts only as far as a long number
 * does (WIDTH.most), so on a page it does not leave every other column a part of its own.
 */
function partsIn(needs: readonly ColumnNeed[], room: BlockRoom): number[][] {
  const [first, ...rest] = needs;
  if (first === undefined) return [];
  const across = roomAcross(room);
  const whole = leastRoom(first, room);
  const beside = across - (whole > across / 2 ? leastRoom(first, room, false) : whole);
  const parts: number[][] = [];
  let left = 0;
  rest.forEach((need, i) => {
    const takes = leastRoom(need, room);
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
function narrowIn(needs: readonly ColumnNeed[], room: BlockRoom, fit: TableFit): Set<number> {
  const at = { ...room, textSize: fit.textSize };
  return new Set(
    fit.parts.flatMap((part) =>
      narrowColumns(needsOf(needs, part), at).flatMap((i) => part[i] ?? []),
    ),
  );
}

/**
 * The fit of a table split into parts, or undefined where no more of its numbers stay whole than
 * in `one`, the whole table in the smallest text. The parts are as few as that text gives, in the
 * largest text that needs no more of them.
 */
function splitFit(needs: readonly ColumnNeed[], room: BlockRoom, one: TableFit) {
  const fits = sizesFrom(room.textSize).map((textSize) => ({
    textSize,
    parts: partsIn(needs, { ...room, textSize }),
  }));
  const fewest = fits.at(-1);
  if (fewest === undefined || fewest.parts.length < 2) return undefined;
  const narrow = narrowIn(needs, room, fewest).size;
  if (narrow >= narrowIn(needs, room, one).size) return undefined;
  return fits.find(
    (fit) => fit.parts.length === fewest.parts.length && narrowIn(needs, room, fit).size <= narrow,
  );
}

/** The largest text the whole table fits in, or undefined. */
function wholeFit(needs: readonly ColumnNeed[], room: BlockRoom): number | undefined {
  return sizesFrom(room.textSize).find(
    (textSize) => narrowColumns(needs, { ...room, textSize }).length === 0,
  );
}

/**
 * How a table of columns that need `needs` prints in `room`, with its warnings to `warn`. `splits`
 * says whether the block can print its columns in the parts of a fit; without it, it cannot. A room
 * that is a guess changes nothing and warns of nothing.
 */
export function fitTable(
  needs: readonly ColumnNeed[],
  room: BlockRoom,
  splits: ((fit: TableFit) => boolean) | undefined,
  warn: Warn | undefined,
): TableFit {
  const all = [needs.map((_, i) => i)];
  if (room.guessed === true) return { textSize: room.textSize, parts: all };
  const textSize = wholeFit(needs, room);
  if (textSize !== undefined) return { textSize, parts: all };
  const one = { textSize: Math.min(room.textSize, SMALLEST_TEXT_PT), parts: all };
  const split = splits && splitFit(needs, room, one);
  const fit = split && splits(split) ? split : one;
  warnOf(needs, room, fit, warn);
  return fit;
}

/** Warns of a table that prints in parts, and of numbers or dates that may break even so. */
function warnOf(
  needs: readonly ColumnNeed[],
  room: BlockRoom,
  fit: TableFit,
  warn: Warn | undefined,
): void {
  const { turned } = room;
  const landscape =
    turned !== undefined && wholeFit(needs, { ...room, width: turned }) !== undefined;
  const parts = fit.parts.length;
  if (parts > 1) {
    const message =
      `The table needs more width than it has, so its columns print in ${String(parts)} parts, ` +
      "one below the other, each with the first column";
    const instead = landscape ? "; a landscape page would hold them side by side." : ".";
    warn?.(warning("table-split", message + instead));
  }
  const narrow = narrowIn(needs, room, fit).size;
  if (narrow === 0) return;
  const columns =
    narrow === 1
      ? "1 column is narrower than its"
      : `${String(narrow)} columns are narrower than their`;
  const message =
    `The table needs more width than it has: ${columns} longest number or date, which may break ` +
    "across lines";
  warn?.(
    warning("table-too-wide", message + (landscape ? "; a landscape page would hold it." : ".")),
  );
}
