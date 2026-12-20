// The width of a table's columns (#559): each column is measured as its cells print, formatted, so
// an amount or a long date keeps the room it prints in, and plain text wraps between its words
// instead. A count of the raw value's characters gave 1450000.5 nine characters, which printed as
// "£1,450,000.50" in thirteen, and broke inside the number next to a long text column.
import assert from "node:assert/strict";
import { after, suite, test } from "node:test";
import {
  jsonReader,
  renderBlock,
  renderPdf,
  resolveLocale,
  type Block,
  type BlockContext,
} from "../../../src/engine/index.ts";
import { linesOf } from "../page-lines.ts";
import { testEngine } from "../pdf/trap.ts";
import { cellPoints, columnPoints } from "./helpers.ts";

const engine = testEngine({});
after(() => engine.close());

/** A long text: wider than a column gets, with short words, so it may wrap. */
const NOTE =
  "Renewal of the regional maintenance contract, with the second site and its spare parts.";

/** Four amounts in pounds and a note, the case of #559. */
const SOURCE = JSON.stringify([
  { a: 1450000.5, b: 1450000.5, c: 1450000.5, d: 1450000.5, note: NOTE },
]);
const AMOUNTS = jsonReader.read(SOURCE);

const money = { style: "currency", currency: "GBP" } as const;

/** The table of #559: four amounts in pounds, then the note. */
const AMOUNTS_BLOCK: Block = {
  type: "table",
  data: "amounts",
  columns: [
    ...["a", "b", "c", "d"].map((column) => ({ column, number: money })),
    { column: "note", label: "Note" },
  ],
};

function render(block: Block, data = AMOUNTS) {
  const context: BlockContext = {
    locale: resolveLocale({ tag: "en-GB" }),
    data: () => data,
  };
  return renderBlock(block, context);
}

suite("columns as their cells print", () => {
  test("amounts beside a long text keep the room of their formatted text; the text wraps", () => {
    const html = render(AMOUNTS_BLOCK);
    assert.match(html, /£1,450,000\.50/);
    const [a, b, c, d, note] = columnPoints(html);
    for (const width of [a, b, c, d]) {
      assert.ok(
        width !== undefined && width >= cellPoints("£1,450,000.50", { bold: false, tabular: true }),
        String(width),
      );
    }
    // the note takes the rest, less than it needs on one line
    assert.ok(
      note !== undefined && note < cellPoints(NOTE, { bold: false, tabular: false }),
      String(note),
    );
  });

  test("a long date keeps the room of its formatted text beside a long text", () => {
    const data = jsonReader.read(
      JSON.stringify([{ due: "2026-12-31", note: NOTE.repeat(3) }, { due: "2026-01-01" }]),
      { types: { due: "date" } },
    );
    const block: Block = {
      type: "table",
      data: "dates",
      columns: [
        ...Array.from({ length: 4 }, () => ({ column: "due", date: { style: "long" as const } })),
        { column: "note" },
      ],
    };
    const html = render(block, data);
    assert.match(html, /31 December 2026/);
    for (const width of columnPoints(html).slice(0, 4)) {
      assert.ok(
        width >= cellPoints("31 December 2026", { bold: false, tabular: false }),
        String(width),
      );
    }
  });
});

suite("a cell of many words", () => {
  test("is measured, however many words it has", () => {
    // more words than a function call takes arguments: a spread of them overflowed the stack
    const words = jsonReader.read(JSON.stringify([{ note: "a ".repeat(300_000) }]));
    const html = render({ type: "table", data: "words" }, words);
    assert.match(html, /<col style="width: 100\.00%">/);
  });
});

suite("the total row", () => {
  test("a total wider than its column's cells keeps its room", () => {
    const data = jsonReader.read(
      JSON.stringify(Array.from({ length: 12 }, () => ({ name: NOTE, n: 99999999 }))),
    );
    const block: Block = {
      type: "table",
      data: "totals",
      columns: [{ column: "name" }, { column: "n" }],
      total: { label: "Total", columns: ["n"] },
    };
    const html = render(block, data);
    assert.match(html, /1,199,999,988/);
    const [, n] = columnPoints(html);
    assert.ok(
      n !== undefined && n >= cellPoints("1,199,999,988", { bold: true, tabular: true }),
      String(n),
    );
  });
});

test("printed, every amount beside the long text stands on one line", async () => {
  const pdf = await renderPdf(
    {
      schemaVersion: 1,
      data: [{ name: "amounts", format: "json", content: SOURCE }],
      report: { schemaVersion: 1, sections: [{ blocks: [AMOUNTS_BLOCK] }] },
    },
    { engine },
  );
  const text = (await linesOf(pdf)).flat().join("\n");
  // the lines join their runs without spaces; a broken amount ends a line with "£1,450,000."
  assert.equal(text.match(/£1,450,000\.50/g)?.length, 4, text);
});
