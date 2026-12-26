// The warnings of a table, a pivot or line items whose columns need more than the room: table-split
// for a table that prints in parts (#694), and table-too-wide (#599) where a number or a date may
// break across lines even so. Each says whether a landscape page would hold the columns.
// table-fit.test.ts checks what prints.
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
import { invoice, PLAIN, render } from "./lineitems-helpers.ts";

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

/** The warning for a table in `parts` parts, at `path`. */
const split = (parts: number, landscape: boolean, path?: string) => ({
  code: "table-split",
  path,
  message:
    `The table needs more width than it has, so its columns print in ${String(parts)} parts, one below ` +
    `the other, each with the first column${landscape ? "; a landscape page would hold them side by side" : ""}.`,
});

suite("a table of amounts with more columns than its room holds", () => {
  test("is silent in smaller text, and warns at the block once its columns split", () => {
    assert.deepEqual(warningsOf(4), []);
    assert.deepEqual(warningsOf(5), []);
    assert.deepEqual(warningsOf(8), [split(2, true)]);
    assert.deepEqual(warningsOf(14), [split(3, false)]);
  });

  test("on a landscape page, splits only where that is too narrow as well", () => {
    const room = roomOf(defaultLength, "landscape");
    assert.deepEqual(warningsOf(8, { room }), []);
    assert.deepEqual(warningsOf(14, { room }), [split(2, false)]);
  });

  test("in a column, measures the column's room, on a landscape page too", () => {
    const beside = (block: Block): Block => ({
      type: "columns",
      columns: [{ blocks: [block as ContentBlock] }, { blocks: [] }],
    });
    // three amounts, the note and the flag need more than half a portrait page, and fit half a turned one
    assert.deepEqual(warningsOf(1, {}, beside), []);
    assert.deepEqual(warningsOf(3, {}, beside), [split(2, true, "/columns/0/blocks/0")]);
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
    const names = Array.from({ length: 8 }, (_, i) => `c${String(i)}`);
    const row = Object.fromEntries(names.map((name) => [name, "x".repeat(60)]));
    const data = jsonReader.read(JSON.stringify([row, { ...row, c7: Number.MAX_SAFE_INTEGER }]));
    const [warning] = warningsOf(0, { data: () => data }, () => ({ type: "table", data: "x" }));
    assert.equal(warning?.code, "table-split");
  });

  test("a number longer than the page warns: alone too wide, and beside a split of the rest", () => {
    const codes = (count: number) => {
      const columns = ["name", "long", ...Array.from({ length: count }, (_, i) => `n${String(i)}`)];
      const row = ["a", 1e200, ...Array.from({ length: count }, () => 1450000.5)];
      return warningsOf(0, { data: () => ({ columns, rows: [row] }) }, () => ({
        type: "table",
        data: "x",
        columns: columns.map((column) => ({ column, number: money })),
      }));
    };
    // splitting a table in which only that number is too wide would help nothing
    assert.deepEqual(
      codes(1).map(({ code }) => code),
      ["table-too-wide"],
    );
    const both = codes(12);
    assert.deepEqual(
      both.map(({ code }) => code),
      ["table-split", "table-too-wide"],
    );
    assert.match(both[1]?.message ?? "", /1 column is narrower than its/);
  });
});

suite("which tables warn", () => {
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

test("line items shrink where only the total, in its larger size, does not fit", () => {
  const items = invoice([{ description: "Fee", quantity: 1, unitPrice: "1450000.50" }], "GBP", {
    ...PLAIN,
    description: "Item",
    quantity: "Qty",
    unitPrice: "Price",
  });
  // 222 points: room for the total at the size of the body, not at that of a heading
  const printed = (size?: string, width = 222) => {
    const room = { ...blockRoom(undefined, "portrait", size), width };
    return {
      small: render(items, { room }).includes("ps-table-small"),
      codes: warningsOf(0, { room }, () => items).map(({ code }) => code),
    };
  };
  assert.deepEqual(printed(), { small: false, codes: [] });
  assert.deepEqual(printed("font.size.h3"), { small: true, codes: [] });
  // the smallest text holds the total here in the size of the other rows, not in a larger one
  assert.deepEqual(printed("font.size.h3", 184), { small: true, codes: [] });
  assert.deepEqual(printed("font.size.h3", 150), { small: true, codes: ["table-too-wide"] });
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
