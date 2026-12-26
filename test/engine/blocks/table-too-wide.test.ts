// The warning table-too-wide (#599): the columns of a table, a pivot or line items need more than
// the room, so a number or a date may break across lines. The message says how many columns are too
// narrow, and whether a landscape page would hold them.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { roomOf } from "../../../src/engine/blocks/room.ts";
import {
  jsonReader,
  renderBlock,
  resolveLocale,
  type Block,
  type BlockContext,
  type RenderWarning,
} from "../../../src/engine/index.ts";
import type { ContentBlock } from "../../../src/engine/schema/types.ts";
import { defaultLength } from "../../../src/engine/tokens/defaults.ts";
import { blockRoom } from "../../../src/engine/templates/page-room.ts";
import { invoice, PLAIN } from "./lineitems-helpers.ts";

/** A long text: wider than a column gets, with short words, so it may wrap. */
const NOTE = "Renewal of the regional maintenance contract, with the second site and its parts.";
const money = { style: "currency", currency: "GBP" } as const;

/** The warnings of a table of `count` amounts beside a note, in `room`. */
function warningsOf(count: number, more: Partial<BlockContext> = {}, wrap = (b: Block) => b) {
  const names = Array.from({ length: count }, (_, i) => `a${String(i)}`);
  const amounts = Object.fromEntries(names.map((name) => [name, 1450000.5]));
  const data = jsonReader.read(JSON.stringify([{ ...amounts, note: NOTE, done: true }]));
  const warnings: RenderWarning[] = [];
  const block: Block = {
    type: "table",
    data: "amounts",
    columns: [
      ...names.map((column) => ({ column, number: money })),
      { column: "note" },
      { column: "done" },
    ],
  };
  renderBlock(wrap(block), {
    locale: resolveLocale({ tag: "en-GB" }),
    data: () => data,
    warn: (warning) => warnings.push(warning),
    ...more,
  });
  return warnings.map(({ code, path, message }) => ({ code, path, message }));
}

/** The warning for `count` columns too narrow for a number, at `path`. */
const narrow = (count: number, landscape: boolean, path?: string) => ({
  code: "table-too-wide",
  path,
  message:
    `The table needs more width than it has: ${String(count)} columns are narrower than their ` +
    `longest number or date, which may break across lines${landscape ? "; a landscape page would hold it" : ""}.`,
});

suite("a table of amounts with more columns than its room holds", () => {
  test("warns at the block, and says whether a landscape page holds it", () => {
    assert.deepEqual(warningsOf(4), []);
    assert.deepEqual(warningsOf(8), [narrow(8, true)]);
    assert.deepEqual(warningsOf(14), [narrow(14, false)]);
  });

  test("on a landscape page, warns only where that is too narrow as well", () => {
    const room = roomOf(defaultLength, "landscape");
    assert.deepEqual(warningsOf(8, { room }), []);
    assert.deepEqual(warningsOf(14, { room }), [narrow(14, false)]);
  });

  test("in a column, measures the column's room, on a landscape page too", () => {
    const beside = (block: Block): Block => ({
      type: "columns",
      columns: [{ blocks: [block as ContentBlock] }, { blocks: [] }],
    });
    // two amounts, the note and the flag need more than half a portrait page, and fit half a turned one
    assert.deepEqual(warningsOf(1, {}, beside), []);
    assert.deepEqual(warningsOf(2, {}, beside), [narrow(2, true, "/columns/0/blocks/0")]);
  });
});

suite("what counts as too narrow", () => {
  test("stays silent for text whose words break, and for a number in a column of long text", () => {
    const long = "Donaudampfschifffahrtsgesellschaftskapitaen";
    const row = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`c${String(i)}`, long]));
    const data = jsonReader.read(JSON.stringify([row, { ...row, c0: 7 }]));
    assert.deepEqual(
      warningsOf(0, { data: () => data }, () => ({ type: "table", data: "x" })),
      [],
    );
  });

  test("measures a number behind a text as wide as a column gets", () => {
    const row = Object.fromEntries(["a", "b", "c", "d", "e"].map((name) => [name, "x".repeat(60)]));
    const data = jsonReader.read(JSON.stringify([row, { ...row, a: Number.MAX_SAFE_INTEGER }]));
    const [warning] = warningsOf(0, { data: () => data }, () => ({ type: "table", data: "x" }));
    assert.equal(warning?.code, "table-too-wide");
    assert.match(warning.message, /1 column is narrower than its/);
  });

  test("a room that is a guess, of a template without its page, does not warn", () => {
    const room = blockRoom(undefined, undefined);
    assert.deepEqual(warningsOf(8, { room }), []);
    assert.equal(warningsOf(8, { room: blockRoom(undefined, "portrait") }).length, 1);
  });

  test("a pivot and line items warn as a table does", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ month: `m${String(i)}`, n: 123456789 }));
    const data = jsonReader.read(JSON.stringify(rows));
    const view = { cols: ["month"], values: [{ field: "n", agg: "sum" }] };
    const pivot = warningsOf(0, { data: () => data }, () => ({ type: "pivot", data: "d", view }));
    assert.deepEqual(
      pivot.map(({ code }) => code),
      ["table-too-wide"],
    );
    const items = invoice(
      [{ description: "Work", quantity: 1, unitPrice: "1450000.50" }],
      "GBP",
      PLAIN,
    );
    const beside = warningsOf(0, {}, () => ({
      type: "columns",
      columns: [
        { width: 1, blocks: [items] },
        { width: 3, blocks: [] },
      ],
    }));
    assert.deepEqual(
      beside.map(({ code }) => code),
      ["table-too-wide"],
    );
  });
});

test("line items warn where only the total, in its larger size, does not fit", () => {
  const items = invoice([{ description: "Fee", quantity: 1, unitPrice: "1450000.50" }], "GBP", {
    ...PLAIN,
    description: "Item",
    quantity: "Qty",
    unitPrice: "Price",
  });
  // 222 points: room for the total at the size of the body, not at that of a heading
  const codes = (size?: string) => {
    const room = { ...blockRoom(undefined, "portrait", size), width: 222 };
    return warningsOf(0, { room }, () => items).map(({ code }) => code);
  };
  assert.deepEqual(codes(), []);
  assert.deepEqual(codes("font.size.h3"), ["table-too-wide"]);
});

suite("a pivot's value columns", () => {
  /** The warnings of a pivot of `value` over twelve months, by `agg`. */
  function pivotOf(value: (month: number) => unknown, agg: string) {
    const rows = Array.from({ length: 12 }, (_, i) => ({ month: `m${String(i)}`, v: value(i) }));
    const view = { cols: ["month"], values: [{ field: "v", agg }] };
    const read = jsonReader.read(JSON.stringify(rows), {
      types: agg === "max" ? { v: "date" } : {},
    });
    return warningsOf(0, { data: () => read }, () => ({ type: "pivot", data: "d", view }));
  }

  test("one long number among twelve months counts its column and the total's, and fits a landscape page", () => {
    const [warning] = pivotOf((i) => (i === 3 ? 123456 : 5), "sum");
    assert.match(
      warning?.message ?? "",
      /: 2 columns are narrower .*; a landscape page would hold it/,
    );
  });

  test("dates warn, as in a table", () => {
    const [warning] = pivotOf((i) => `2026-01-${String(i + 10)}`, "max");
    assert.equal(warning?.code, "table-too-wide");
  });
});
