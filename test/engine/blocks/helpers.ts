// Helpers for the block tests: the error a block must fail with, and the text of a printed table.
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
