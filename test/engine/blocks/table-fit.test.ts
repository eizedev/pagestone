// A table too wide for its room (#694): it prints in smaller text, down to 7.5 pt, and then with its
// columns in several parts, each with the first column. A pivot and line items take only the first
// step. Printed, no amount breaks inside itself, whatever the number of columns.
import assert from "node:assert/strict";
import { after, suite, test } from "node:test";
import {
  builtinTemplates,
  checkRender,
  createCatalogue,
  jsonReader,
  renderBlock,
  renderPdf,
  resolveLocale,
  type Block,
  type BlockContext,
  type RenderOptions,
  type RenderRequest,
  type RenderWarning,
} from "../../../src/engine/index.ts";
import { DEFAULT_ROOM } from "../../../src/engine/blocks/room.ts";
import { blockRoom, pageRoom } from "../../../src/engine/templates/page-room.ts";
import {
  budgetCounter,
  printBudget,
  ReportTooLargeError,
  type PrintBudget,
} from "../../../src/engine/budget.ts";
import { linesOf } from "../page-lines.ts";
import { testEngine } from "../pdf/trap.ts";
import { headers, rows } from "./helpers.ts";
import { invoice, PLAIN } from "./lineitems-helpers.ts";

const engine = testEngine({});
after(() => engine.close());

const NAMES = ["Northwind Trading Company", "Donaudampfschifffahrtsgesellschaft", "Bluewater"];
const AMOUNT = 1450000.5;
const PRINTED = "£1,450,000.50";
const money = { style: "currency", currency: "GBP" } as const;

const months = (count: number) => Array.from({ length: count }, (_, i) => `M${String(i + 1)}`);

/** Rows of a customer and `count` months of AMOUNT, as JSON. */
const source = (count: number, names: readonly string[] = NAMES) =>
  JSON.stringify(
    names.map((name) => ({
      Customer: name,
      ...one(count),
    })),
  );

/** The amounts of one row over `count` months. */
const one = (count: number) => Object.fromEntries(months(count).map((month) => [month, AMOUNT]));

const table = (count: number): Block => ({
  type: "table",
  data: "d",
  columns: [{ column: "Customer" }, ...months(count).map((column) => ({ column, number: money }))],
});

const text: Block = { type: "text", format: "markdown", content: "Text" };

const render = (block: Block, json: string, more: Partial<BlockContext> = {}) =>
  renderBlock(block, {
    locale: resolveLocale({ tag: "en-GB" }),
    data: () => jsonReader.read(json),
    ...more,
  });

/** The parts of a printed table, each its HTML. */
const partsOf = (html: string) => html.split(/(?=<div class="ps-table)/).filter(Boolean);

/** The text size of a printed table in points, or undefined for the body's. */
const sizeOf = (html: string) => {
  const [, size] = /class="ps-table ps-table-small" style="font-size: ([\d.]+)pt"/.exec(html) ?? [];
  return size === undefined ? undefined : Number(size);
};

suite("a table too wide for its page", () => {
  test("prints in the body's text while it fits, then smaller, then in parts", () => {
    const four = render(table(4), source(4));
    assert.equal(sizeOf(four), undefined);
    assert.equal(partsOf(four).length, 1);
    const six = render(table(6), source(6, ["Bluewater"]));
    assert.equal(partsOf(six).length, 1);
    const size = sizeOf(six) ?? 0;
    assert.ok(size >= 7.5 && size < 9.5, String(size));
    assert.equal(partsOf(render(table(12), source(12))).length, 3);
  });

  test("repeats the first column and every row in each part, and leaves no column out", () => {
    const parts = partsOf(render(table(12), source(12)));
    const heads = parts.map((part) => headers(part));
    for (const [first] of heads) assert.equal(first, "Customer");
    assert.deepEqual(
      heads.flatMap(([, ...rest]) => rest),
      months(12),
    );
    for (const part of parts) {
      assert.deepEqual(
        rows(part).map((row) => row.split("|")[0]),
        NAMES,
      );
    }
    assert.equal(new Set(parts.map(sizeOf)).size, 1, "all parts in one text size");
  });
});

suite("the total row of a table in parts", () => {
  test("ends each part with the total row, its label in each", () => {
    const names = months(12);
    const block = { ...table(12), total: { label: "Total", columns: names } } as Block;
    for (const part of partsOf(render(block, source(12)))) {
      const last = rows(part).at(-1)?.split("|") ?? [];
      assert.equal(last[0], "Total");
      assert.ok(
        last.slice(1).every((sum) => sum === "£4,350,001.50"),
        String(last),
      );
      assert.match(part, /<tr class="ps-table-total">/);
    }
  });

  test("labels the total row of a part whose columns are all added up", () => {
    const json = JSON.stringify(NAMES.map((name) => ({ Year: 2026, ...one(12), Customer: name })));
    const summed = ["Year", ...months(12)];
    const columns = (first: readonly string[]) => [
      ...first.map((column) => ({ column })),
      ...months(12).map((column) => ({ column, number: money })),
    ];
    const total = { label: "Total", columns: summed };
    const last = (first: readonly string[]) =>
      partsOf(render({ type: "table", data: "d", columns: columns(first), total }, json)).map(
        (part) => rows(part).at(-1)?.split("|") ?? [],
      );
    const [head = [], ...others] = last(["Year", "Customer"]);
    assert.deepEqual(head.slice(0, 2), ["6,078", "Total"]);
    assert.ok(others.length > 0);
    for (const cells of others) assert.equal(cells[0], "Total");
    // no column is free for a label, so no part shows one in place of a sum
    for (const cells of last(["Year"])) assert.equal(cells[0], "6,078");
  });
});

suite("a table left as it is", () => {
  test("keeps its numbers whole in a part whose first column takes a long label", async () => {
    const columns = [
      { column: "Year" },
      ...months(10).map((column) => ({ column, number: money })),
      { column: "Note" },
    ];
    const total = { label: "Gesamtsumme", columns: ["Year", ...months(10)] };
    const row = { Year: 2026, ...one(10), Note: "final" };
    const request: RenderRequest = {
      schemaVersion: 1,
      locale: { tag: "en-GB" },
      data: [{ name: "d", format: "json", content: JSON.stringify([row, row]) }],
      report: {
        schemaVersion: 1,
        sections: [{ blocks: [{ type: "table", data: "d", columns, total }] }],
      },
    };
    const lines = (await linesOf(await renderPdf(request, { engine }))).flat().join("\n");
    assert.equal(lines.split(PRINTED).length - 1, 20);
    assert.equal(lines.split("£2,900,001.00").length - 1, 10);
  });

  test("keeps the size of a design whose text is smaller than that", () => {
    const room = { ...DEFAULT_ROOM, textSize: 6 };
    assert.equal(sizeOf(render(table(8), source(8), { room })), undefined);
  });

  test("is left alone where the template does not name its page", () => {
    const html = render(table(12), source(12), { room: blockRoom(undefined, undefined) });
    assert.equal(partsOf(html).length, 1);
    assert.equal(sizeOf(html), undefined);
  });

  test("lets words that break in any case give way before a number", () => {
    const hash = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
    const json = JSON.stringify([{ id: 1, a: hash, b: hash, c: hash, total: AMOUNT }]);
    const columns = [
      ...["id", "a", "b", "c"].map((column) => ({ column })),
      { column: "total", number: money },
    ];
    const html = render({ type: "table", data: "d", columns }, json);
    assert.equal(partsOf(html).length, 1);
    assert.equal(sizeOf(html), undefined);
  });
});

test("a pivot and line items print in smaller text, never in parts", () => {
  const json = JSON.stringify(months(12).map((month) => ({ month, n: 1234567 })));
  const view = { cols: ["month"], values: [{ field: "n", agg: "sum" }] };
  const pivot = render({ type: "pivot", data: "d", view }, json);
  assert.equal(partsOf(pivot).length, 1);
  assert.equal(sizeOf(pivot), 7.5);
  const items = invoice(
    [{ description: "Work", quantity: 1, unitPrice: "1450000.50" }],
    "GBP",
    PLAIN,
  );
  const room = { ...DEFAULT_ROOM, width: 150 };
  assert.equal(sizeOf(render(items, "[]", { room })), 7.5);
});

suite("the print budget", () => {
  test("counts the first column in every part", () => {
    // 4 rows of 13 columns, and the first column twice more
    const budget = budgetCounter(printBudget({ printedCells: 4 * (13 + 2) }));
    assert.equal(partsOf(render(table(12), source(12), { budget })).length, 3);
    assert.equal(budget.room("printedCells"), 0);
  });

  test("counts rows of smaller text as lower", () => {
    const page = pageRoom(undefined, "portrait");
    const pages = Math.floor(page.height / (page.row - 2 * page.lineHeight)) + 1;
    const counted = (smaller: number) => () => {
      budgetCounter(printBudget({ pages: 0 }), page).rows(pages - 1, smaller);
    };
    assert.doesNotThrow(counted(2));
    assert.throws(counted(0), ReportTooLargeError);
  });
});

test("printed, a size a template sets on its cells gives way to the smaller text", async () => {
  const report = builtinTemplates().report ?? assert.fail();
  const css = `${report.files["titles.css"] ?? ""}\n.own td, body .ps-table table tr td { font-size: calc(var(--ps-font-size-body) * 1.5); }`;
  const own = { ...report, name: "own", files: { ...report.files, "titles.css": css } };
  const request: RenderRequest = {
    schemaVersion: 1,
    template: "own",
    locale: { tag: "en-GB" },
    data: [{ name: "d", format: "json", content: source(6, ["Bluewater"]) }],
    report: { schemaVersion: 1, sections: [{ blocks: [table(6)] }] },
  };
  const pdf = await renderPdf(request, { engine, catalogue: createCatalogue([own]) });
  const text = (await linesOf(pdf)).flat().join("\n");
  assert.equal(text.split(PRINTED).length - 1, 6);
});

const break_: Block = { type: "pagebreak" };
const LONG = Array<string>(100).fill("Bluewater");

/** The request of `blocks` over 100 rows of `count` months. */
const reportOf = (blocks: Block[], count: number): RenderRequest => ({
  schemaVersion: 1,
  locale: { tag: "en-GB" },
  data: [
    { name: "d", format: "json", content: source(count, LONG) },
    { name: "zero", format: "json", content: JSON.stringify([{ a: "x", b: 0 }]) },
  ],
  report: { schemaVersion: 1, sections: [{ blocks }] },
});

/** The warnings of a render within `limits`. */
const rendered = async (request: RenderRequest, limits: Partial<RenderOptions>) => {
  let warnings: readonly RenderWarning[] = [];
  const onWarnings = (given: readonly RenderWarning[]) => (warnings = given);
  await renderPdf(request, { engine, ...limits, onWarnings });
  return warnings;
};

/** The codes of the warnings of `blocks` within `budget`, from the render and from the check. */
const warned = async (blocks: Block[], budget: Partial<PrintBudget>, count = 8) => {
  const request = reportOf(blocks, count);
  const codes = (given: readonly RenderWarning[]) => given.map(({ code }) => code);
  return {
    codes: codes(await rendered(request, { budget })),
    checked: codes(await checkRender(request, { budget })),
  };
};

suite("a report that prints only without parts", () => {
  test("prints its table as a whole when the parts are over the cells", async () => {
    // 101 rows of 9 columns; in 2 parts, the first column once more
    const whole = { codes: ["table-too-wide"], checked: ["table-too-wide"] };
    assert.deepEqual(await warned([table(8)], { printedCells: 101 * 9 }), whole);
    const split = { codes: ["table-split"], checked: ["table-split"] };
    assert.deepEqual(await warned([table(8)], { printedCells: 101 * 10 }), split);
  });

  test("prints its table as a whole when the parts are over the pages", async () => {
    // each table fills 4 pages as a whole, and 6 in parts
    // a check prints nothing, so it does not know the pages
    const whole = { codes: ["table-too-wide"], checked: ["table-split"] };
    assert.deepEqual(await warned([table(8)], { pages: 5 }), whole);
    assert.deepEqual((await warned([table(8)], { pages: 6 })).codes, ["table-split"]);
    const after = [text, break_, text, break_, table(8)];
    assert.deepEqual((await warned(after, { pages: 7 })).codes, ["table-too-wide"]);
    const beside = {
      type: "columns",
      columns: [{ blocks: [table(4)] }, { blocks: [text] }],
    } as Block;
    assert.deepEqual((await warned([beside], { pages: 5 }, 4)).codes, ["table-too-wide"]);
    await assert.rejects(warned([table(8)], { pages: 2 }), ReportTooLargeError);
  });

  test("names the limit, and gives every other warning once", async () => {
    const pie: Block = { type: "chart", chart: "pie", data: "zero", category: "a", value: "b" };
    const request = reportOf([pie, table(8)], 8);
    const limits: [Partial<RenderOptions>, string][] = [
      [{ budget: { printedCells: 101 * 9 } }, "limits.budget.printedCells"],
      [{ budget: { pages: 5 } }, "limits.budget.pages"],
      [{ blockLimits: { outputBytes: 37_500 } }, "limits.block.outputBytes"],
    ];
    for (const [limit, name] of limits) {
      const [zero, wide, ...more] = await rendered(request, limit);
      assert.equal(zero?.code, "pie-all-zero", name);
      assert.equal(wide?.code, "table-too-wide", name);
      assert.ok(wide.message.endsWith(`the report would be over ${name}.`), wide.message);
      assert.deepEqual(more, []);
    }
  });
});

test("printed, no amount breaks with 1 to 24 months, on either page", async () => {
  for (const template of ["report", "report-landscape"]) {
    for (let count = 1; count <= 24; count += 1) {
      const request: RenderRequest = {
        schemaVersion: 1,
        template,
        locale: { tag: "en-GB" },
        data: [{ name: "d", format: "json", content: source(count) }],
        report: { schemaVersion: 1, sections: [{ blocks: [table(count)] }] },
      };
      const text = (await linesOf(await renderPdf(request, { engine }))).flat().join("\n");
      const whole = text.split(PRINTED).length - 1;
      assert.equal(whole, count * NAMES.length, `${template}, ${String(count)} months`);
    }
  }
});
