// The byte limit of a block that prints one text many times: a table that names a column again and
// again, a pivot with the same text in every subtotal. It stops before the HTML fills the memory,
// and it refuses nothing that fits.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { Worker } from "node:worker_threads";
import { jsonReader, renderBlock, resolveLocale, type Block } from "../../../src/engine/index.ts";
import { fails } from "./helpers.ts";

const LEVELS = ["b", "c", "e", "f", "g", "h", "i"];

const table = (columns: number): Block => ({
  type: "table",
  data: "d",
  columns: Array.from({ length: columns }, () => ({ column: "a" })),
});

const pivot = (values: number): Block => ({
  type: "pivot",
  data: "d",
  view: {
    rows: ["r", ...LEVELS],
    values: Array.from({ length: values }, () => ({ field: "a", agg: "first" })),
  },
});

/** `count` rows with `text` in the column `a`. */
const rowsOf = (count: number, text: string) =>
  Array.from({ length: count }, (_, i) => ({
    r: `r${String(i)}`,
    ...Object.fromEntries(LEVELS.map((level) => [level, "x"])),
    a: `${String(i)}${text}`,
  }));

/** The code of the error `block` ends with in a process of little memory, "" for none. */
async function codeOf(block: Block, rows: object[]): Promise<unknown> {
  const worker = new Worker(new URL("render-worker.ts", import.meta.url), {
    workerData: { block, rows },
    resourceLimits: { maxOldGenerationSizeMb: 256 },
  });
  try {
    return await new Promise((resolve, reject) => {
      worker.once("message", resolve).once("error", reject);
    });
  } finally {
    await worker.terminate();
  }
}

suite("a text printed many times", () => {
  test("a table over the byte limit stops before it fills the memory", async () => {
    assert.equal(await codeOf(table(200), rowsOf(99, "&".repeat(20_000))), "block-too-large");
  });

  test("a table of one row does so too", async () => {
    assert.equal(await codeOf(table(200), rowsOf(1, "&".repeat(2_000_000))), "block-too-large");
  });

  test("a pivot does so too", async () => {
    assert.equal(await codeOf(pivot(12), rowsOf(90, "&".repeat(20_000))), "block-too-large");
  });

  for (const [name, block] of [
    ["table", table(3)],
    ["pivot", pivot(2)],
  ] as const) {
    test(`a ${name} exactly at the byte limit prints, and fails one byte below it`, () => {
      // the characters HTML escapes and those of several bytes count as they print
      const data = jsonReader.read(JSON.stringify(rowsOf(4, `&<>"'ä€😀`.repeat(500))));
      const render = (outputBytes?: number) =>
        renderBlock(block, {
          locale: resolveLocale({ tag: "en-GB" }),
          data: () => data,
          ...(outputBytes === undefined ? {} : { limits: { outputBytes } }),
        });
      const html = render();
      const bytes = Buffer.byteLength(html);
      assert.equal(render(bytes), html);
      fails(() => render(bytes - 1), "block-too-large");
    });
  }
});
