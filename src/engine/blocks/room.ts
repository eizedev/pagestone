// The width a block prints in: the page's text width, or its column's in a columns block, in
// points. A chart is drawn at that width, so its text prints at the size of its token and is never
// scaled down (#283); a block too wide for its column makes the columns stack (columns.ts).
import { defaultLength } from "../tokens/defaults.ts";

/** The width a block prints in, and the gap between two columns of a columns block, in points. */
export interface BlockRoom {
  readonly width: number;
  readonly gap: number;
}

/**
 * The room of a page, from the length of each token: the page's width less its inside and outside
 * margins, turned on a landscape page, and the gap between two columns (blocks.css, `.ps-columns`).
 */
export function roomOf(
  length: (token: string) => number,
  page: "portrait" | "landscape",
): BlockRoom {
  const across = page === "portrait" ? "page.width" : "page.height";
  const width = length(across) - length("page.margin.inside") - length("page.margin.outside");
  return { width, gap: length("space.5") };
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
