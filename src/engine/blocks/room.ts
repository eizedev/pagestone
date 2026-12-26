// The width a block prints in: the page's text width, or its column's in a columns block, in
// points. A chart is drawn at that width, so its text prints at the size of its token and is never
// scaled down (#283); a block too wide for its column makes the columns stack (columns.ts).
import { defaultLength } from "../tokens/defaults.ts";

/**
 * The width a block prints in, and the gap between two columns of a columns block, in points, with
 * what a table measures its columns against: the size of the body's text, and the padding of a
 * table cell on each side (blocks.css, `.ps-table td`).
 */
export interface BlockRoom {
  readonly width: number;
  readonly gap: number;
  readonly textSize: number;
  /** The line items total's size in points, where it differs from the body. */
  readonly lineItemsTotalSize?: number;
  readonly cellPadding: number;
  /** On a portrait page, the width on the same page turned: what a landscape template gives. */
  readonly turned?: number;
  /** The template names no page, so `width` is a guess: tables keep their text size and columns. */
  readonly guessed?: true;
}

/**
 * The room of a page, from the length of each token: the page's width less its inside and outside
 * margins, turned on a landscape page, the gap between two columns (blocks.css, `.ps-columns`), the
 * body's text size and a table cell's padding.
 */
export function roomOf(
  length: (token: string) => number,
  page: "portrait" | "landscape",
): BlockRoom {
  const margins = length("page.margin.inside") + length("page.margin.outside");
  const shared = {
    gap: length("space.5"),
    textSize: length("font.size.body"),
    cellPadding: length("space.3"),
  };
  if (page === "landscape") return { width: length("page.height") - margins, ...shared };
  const turned = length("page.height") - margins;
  return { width: length("page.width") - margins, ...shared, turned };
}

/** The room of an A4 portrait page in the default design, for a block rendered on its own. */
export const DEFAULT_ROOM: BlockRoom = roomOf(defaultLength, "portrait");

/**
 * The width of each column of `shares` in `room`: the room less the gaps between the columns,
 * shared out by the columns' shares.
 */
export function columnWidths(room: BlockRoom, shares: readonly number[]): number[] {
  const total = shares.reduce((sum, share) => sum + share, 0);
  const across = room.width - room.gap * (shares.length - 1);
  return shares.map((share) => (across * share) / total);
}
