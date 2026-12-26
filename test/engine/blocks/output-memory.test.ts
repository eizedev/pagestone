// The byte limit of a block that prints one text many times: a table that names a column again and
// again, a pivot whose subtotals repeat a text. It stops before the HTML fills the memory,
// and it refuses nothing that fits.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { Worker } from "node:worker_threads";
import { jsonReader, renderBlock, resolveLocale, type Block } from "../../../src/engine/index.ts";
import { renderBlockInTurns } from "../../../src/engine/blocks/render.ts";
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

/** Two groups along `axis`, whose subtotal names its group 71 times: as often as a label has room. */
const named = (axis: "rows" | "cols", group: string): { block: Block; rows: object[] } => ({
  block: {
    type: "pivot",
    data: "d",
    labels: { total: "{label}".repeat(71) },
    view: {
      [axis]: ["group", "item"],
      values: [{ field: "n", agg: "sum" }],
      totals: { rowSubtotals: true, colSubtotals: true },
    },
  },
  rows: ["x", "y"].map((item) => ({ group, item, n: 1 })),
});

/** One cell that lists the texts of all rows, and again in the subtotals of 8 fields on each axis. */
function listed(text: string): { block: Block; rows: object[] } {
  const fields = ["1", "2", "3", "4", "5", "6", "7", "8"];
  const [down, across] = ["r", "c"].map((axis) => fields.map((field) => axis + field));
  const same = Object.fromEntries([...(down ?? []), ...(across ?? [])].map((name) => [name, "a"]));
  // a group prints its subtotal only beside another one, so each field has a second item
  const branches = Object.keys(same).map((name) => ({ ...same, [name]: "b", t: "y" }));
  const long = Array.from({ length: 50 }, (_, i) => ({ ...same, t: `${String(i)}${text}` }));
  const view = {
    rows: down,
    cols: across,
    values: [{ field: "t", agg: "listUnique" }],
    totals: { rowSubtotals: true, colSubtotals: true },
  };
  return { block: { type: "pivot", data: "d", view }, rows: [...branches, ...long] };
}

/** `count` rows with `text` in the column `a`. */
const rowsOf = (count: number, text: string) =>
  Array.from({ length: count }, (_, i) => ({
    r: `r${String(i)}`,
    ...Object.fromEntries(LEVELS.map((level) => [level, "x"])),
    a: `${String(i)}${text}`,
  }));

/** The code of the error `block` ends with in a process of little memory, "" for none. */
async function codeOf(block: Block, rows: object[], turns = false): Promise<unknown> {
  const worker = new Worker(new URL("render-worker.ts", import.meta.url), {
    workerData: { block, rows, turns },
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

  test("a pivot does so for a list of texts in every subtotal", async () => {
    const { block, rows } = listed("€".repeat(40_000));
    assert.equal(await codeOf(block, rows), "block-too-large");
  });

  test("a pivot sorted by such lists prints without making them", async () => {
    // one character outside Latin-1: each of the others takes two bytes of memory
    const { block, rows } = listed(`€${"x".repeat(180_000)}`);
    const { view } = block as Block & { type: "pivot" };
    const value = { field: "t", agg: "listUnique" };
    const sort = Object.keys(rows[0] ?? {})
      .filter((field) => field !== "t")
      .map((field) => ({ field, by: "value", value }));
    const values = [{ field: "t", agg: "count" }];
    const sorted = { ...block, view: { ...view, values, sort } } as Block;
    assert.equal(await codeOf(sorted, rows), "");
  });

  for (const turns of [false, true]) {
    test(`the blocks of a columns block do so together, ${turns ? "in turns" : "at once"}`, async () => {
      const column = { blocks: Array.from({ length: 30 }, () => table(1)) };
      const block = { type: "columns", columns: [column, column] } as Block;
      const rows = rowsOf(1, "&".repeat(1_000_000));
      assert.equal(await codeOf(block, rows, turns), "block-too-large");
    });
  }

  for (const axis of ["rows", "cols"] as const) {
    test(`a pivot does so for a label its subtotals repeat, on the ${axis}`, async () => {
      const { block, rows } = named(axis, "&".repeat(1_000_000));
      assert.equal(await codeOf(block, rows), "block-too-large");
    });
  }
});

suite("the byte limit", () => {
  // the characters HTML escapes and those of several bytes count as they print
  const text = `&<>"'ä€😀`.repeat(500);
  const cases: [string, { block: Block; rows: object[] }][] = [
    ["table", { block: table(3), rows: rowsOf(4, text) }],
    ["pivot", { block: pivot(2), rows: rowsOf(4, text) }],
    ["pivot that lists texts", listed("€&")],
    ["pivot whose subtotals repeat a label", named("rows", text)],
  ];
  for (const [name, { block, rows }] of cases) {
    test(`a ${name} exactly at it prints, and fails one byte below it`, () => {
      const data = jsonReader.read(JSON.stringify(rows));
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

test("a list counts as it is made, also where its format prints nothing of it", () => {
  const { block, rows } = listed("y".repeat(100));
  const view = (block as Block & { type: "pivot" }).view;
  const values = [{ field: "t", agg: "listUnique", format: "bytes" }];
  const data = jsonReader.read(JSON.stringify(rows));
  const render = (outputBytes: number) =>
    renderBlock({ ...block, view: { ...view, values } } as Block, {
      locale: resolveLocale({ tag: "en-GB" }),
      data: () => data,
      limits: { outputBytes },
    });
  const bytes = Buffer.byteLength(render(1_000_000));
  // 50 texts of 100 characters, in many subtotals: more than what the block prints
  fails(() => render(bytes), "block-too-large");
});

test("a columns block in turns counts its own HTML too", async () => {
  const block: Block = {
    type: "columns",
    columns: [1, 2].map(() => ({ blocks: [{ type: "heading", text: "x" }] })),
  };
  const render = (limits = {}) => {
    const context = { locale: resolveLocale({ tag: "en-GB" }), data: () => undefined, limits };
    return renderBlockInTurns(block, context, () => Promise.resolve());
  };
  const bytes = Buffer.byteLength(await render());
  assert.equal(Buffer.byteLength(await render({ outputBytes: bytes })), bytes);
  await assert.rejects(render({ outputBytes: bytes - 1 }), { code: "block-too-large" });
});
