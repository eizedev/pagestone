// Helpers for the block tests: the error a block must fail with, the text and the column widths of
// a printed table, and PNG files of a given size.
import assert from "node:assert/strict";
import { DEFAULT_ROOM } from "../../../src/engine/blocks/room.ts";
import { FIGURE_EM, textNeed } from "../../../src/engine/blocks/table/measure.ts";
import { BlockError, type BlockErrorCode } from "../../../src/engine/index.ts";

/** Fails unless `run` throws a BlockError with this code at this path in the block. */
export function fails(run: () => unknown, code: BlockErrorCode, path = ""): void {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof BlockError);
    assert.deepEqual([error.code, error.path], [code, path]);
    return true;
  });
}

/** The text of each body row, cells joined by "|". */
export function rows(html: string): string[] {
  const body = html.match(/<tbody>(.*?)<\/tbody>/g)?.join("") ?? "";
  return [...body.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map(([, row]) =>
    [...(row ?? "").matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(([, cell]) => cell).join("|"),
  );
}

/** The text of each heading cell of the first chunk, in order. */
export const headers = (html: string) =>
  [...(html.match(/<thead>.*?<\/thead>/)?.[0] ?? "").matchAll(/<th(?: [^>]*)?>(.*?)<\/th>/g)].map(
    ([, text]) => text,
  );

/** The width of each column of a printed table in points, in the room of an A4 page. */
export const columnPoints = (html: string): number[] =>
  [...html.matchAll(/<col style="width: ([\d.]+)%">/g)].map(
    ([, share]) => (Number(share) / 100) * DEFAULT_ROOM.width,
  );

/**
 * The points a text needs on one line in a table cell of an A4 page, its padding on both sides
 * included, less what a column's share loses to its two decimals (table/print.ts): 0.005 % of the
 * room.
 */
export const cellPoints = (text: string, style: { bold: boolean; tabular: boolean }): number =>
  textNeed({ text, ...style, wraps: false }).most * FIGURE_EM * DEFAULT_ROOM.textSize +
  2 * DEFAULT_ROOM.cellPadding -
  DEFAULT_ROOM.width * 0.00005;

/** A PNG of 2 by 1 pixels. */
export const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGNQTX79//9/AAx6BHE7f23gAAAAAElFTkSuQmCC";

/** A PNG header claiming `width` by `height` pixels, with no image data. */
export function pngHeader(width: number, height: number): string {
  const header = Buffer.from(PNG, "base64").subarray(0, 33);
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return header.toString("base64");
}
