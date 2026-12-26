// How the line items block prints: which cells align right, which classes the sums carry for their
// borders and weight (blocks.css), the width of each column, the chunks of a long invoice, and the
// print budget it counts against, as a table does.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { budgetCounter, printBudget } from "../../../src/engine/budget.ts";
import {
  renderPdf,
  ReportTooLargeError,
  type PdfJob,
  type RenderRequest,
} from "../../../src/engine/index.ts";
import { linesOf } from "../page-lines.ts";
import { testEngine } from "../pdf/trap.ts";
import { cellPoints, columnPoints, rows } from "./helpers.ts";
import { invoice, PLAIN, render } from "./lineitems-helpers.ts";

suite("columns", () => {
  test("the description reads left, the numbers right, and the sums carry their kind", () => {
    const html = render(
      invoice([
        { description: "Fee", quantity: 1, unitPrice: "10", taxRate: 19 },
        { description: "Book", quantity: 1, unitPrice: "5" },
      ]),
    );
    // the class each heading and each line's cell carries, in order: none on the description
    const heads = [...html.matchAll(/<th( class="ps-number")?>/g)].map(([, number]) => !!number);
    assert.deepEqual(heads, [false, true, true, true, true]);
    const lines = html.match(/<tr><td[^]*?<\/tr>/g) ?? [];
    assert.equal(lines.length, 2);
    for (const line of lines) {
      const cells = [...line.matchAll(/<td( class="ps-number")?>/g)].map(([, number]) => !!number);
      assert.deepEqual(cells, [false, true, true, true, true], line);
    }
    // the sums' borders and weight hang on these classes (blocks.css)
    const kinds = [...html.matchAll(/<tr class="ps-lineitems-(\w+)">/g)].map(([, kind]) => kind);
    assert.deepEqual(kinds, ["net", "tax", "total"]);
  });

  test("each column has the room of its longest text as it prints, the heading included", () => {
    const description = "Consulting and travel, March.";
    const html = render(invoice([{ description, quantity: 3, unitPrice: "1000" }], "EUR", PLAIN));
    // the longest text of each column: the description, the heading "Quantity" over "3", the
    // heading "Unit price" over "€1,000.00", and the total "€3,000.00" in bold over "Amount"
    const longest = [
      { text: description, bold: false, tabular: false },
      { text: "Quantity", bold: true, tabular: false },
      { text: "Unit price", bold: true, tabular: false },
      { text: "€3,000.00", bold: true, tabular: true },
    ];
    const widths = columnPoints(html);
    assert.equal(widths.length, longest.length);
    longest.forEach(({ text, ...style }, i) => {
      assert.ok((widths[i] ?? 0) >= cellPoints(text, style), `${text}: ${String(widths[i])} pt`);
    });
  });

  test("a long description wraps, and the amounts keep the room of their text", () => {
    const description = "Maintenance of the regional sites. ".repeat(6).trim();
    const html = render(
      invoice([{ description, quantity: 1, unitPrice: "1234567.89" }], "EUR", PLAIN),
    );
    const [first = 0, ...numbers] = columnPoints(html);
    assert.ok(first < cellPoints(description, { bold: false, tabular: false }));
    assert.ok((numbers.at(-1) ?? 0) >= cellPoints("€1,234,567.89", { bold: true, tabular: true }));
  });
});

test("a narrow invoice column keeps the total and its currency on one line, in smaller text too", async () => {
  const bill = invoice([
    {
      description: "Maintenance of the regional sites and replacement of damaged parts",
      quantity: 1,
      unitPrice: "400.00",
      taxRate: 19,
    },
    { description: "Supplies", quantity: 1, unitPrice: "650.00", taxRate: 7 },
    { description: "Fee", quantity: 1, unitPrice: "1.00", taxRate: 0 },
  ]);
  const request = (width: number): RenderRequest => ({
    schemaVersion: 1,
    template: "invoice",
    locale: { tag: "de-DE" },
    report: {
      schemaVersion: 1,
      sections: [
        {
          blocks: [
            {
              type: "columns",
              columns: [
                { width, blocks: [bill] },
                { width: 12 - width, blocks: [] },
              ],
            },
          ],
        },
      ],
    },
  });
  const engine = testEngine();
  try {
    // the block fits a column of 7 shares in the body's size, and one of 6 only in smaller text
    for (const [width, small] of [
      [7, false],
      [6, true],
    ] as const) {
      let html = "";
      const print = (document: string, job?: PdfJob) => engine.print((html = document), job);
      const [lines] = await linesOf(
        await renderPdf(request(width), { engine: { ...engine, print } }),
      );
      assert.ok(lines?.includes("Total1.172,50€"), JSON.stringify(lines));
      assert.equal(html.includes('class="ps-table ps-table-small"'), small, String(width));
    }
  } finally {
    await engine.close();
  }
});

suite("the print budget", () => {
  test("the lines count as a table's cells: header, lines and the sums, times the columns", () => {
    const items = Array.from({ length: 10 }, () => ({
      description: "x",
      quantity: 1,
      unitPrice: "1",
      taxRate: 19,
    }));
    // a header, 10 lines, net, one tax and the total, in 5 columns
    const cells = (1 + 10 + 3) * 5;
    const budget = budgetCounter(printBudget({ printedCells: cells }));
    render(invoice(items), { budget });
    assert.equal(budget.room("printedCells"), 0);
    assert.throws(
      () =>
        render(invoice(items), { budget: budgetCounter(printBudget({ printedCells: cells - 1 })) }),
      ReportTooLargeError,
    );
  });
});

suite("long invoices", () => {
  test("a long invoice prints in chunks like a table, its sums after the last line", () => {
    const items = Array.from({ length: 1000 }, (_, i) => ({
      description: `Line ${String(i)}`,
      quantity: 1,
      unitPrice: "0.01",
    }));
    const html = render(invoice(items, "EUR", PLAIN));
    assert.equal(html.match(/<table>/g)?.length, 1);
    // one line more stays in the first table, so the total does not stand with a single line
    assert.equal(
      render(invoice([...items, ...items.slice(0, 1)], "EUR", PLAIN)).match(/<table>/g)?.length,
      1,
    );
    const more = render(invoice([...items, ...items.slice(0, 2)], "EUR", PLAIN));
    assert.equal(more.match(/<table>/g)?.length, 2);
    assert.match(more, /<tr class="ps-lineitems-total">[^]*<\/table><\/div><\/div>$/);
    // each line once, in order, the last two in the second table, then the total
    const line = (i: number) => `Line ${String(i)}|1|€0.01|€0.01`;
    assert.deepEqual(rows(more), [
      ...items.map((_, i) => line(i)),
      line(0),
      line(1),
      "Total|€10.02",
    ]);
  });
});
