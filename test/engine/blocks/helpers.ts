// Helpers for the block tests: the error a block must fail with, the text of a printed table, and
// PNG files of a given size.
import assert from "node:assert/strict";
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
