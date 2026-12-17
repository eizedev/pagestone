// How the line items block prints: which cells align right, which classes the sums carry for their
// borders and weight (blocks.css), the width of each column, the chunks of a long invoice, and the
// limit and the print budget it counts against, as a table does.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { budgetCounter, printBudget } from "../../../src/engine/budget.ts";
import { ReportTooLargeError } from "../../../src/engine/index.ts";
import { fails, rows } from "./helpers.ts";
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

  test("each column is as wide as its longest text, the heading included", () => {
    const description = "Consulting and travel, March.";
    const html = render(invoice([{ description, quantity: 3, unitPrice: "1000" }], "EUR", PLAIN));
    // the longest text of each column: the description (29), the heading "Quantity" (8) over "3",
    // the heading "Unit price" (10) over "€1,000.00" (9), and "€3,000.00" (9) over "Amount" (6);
    // the table prints each as its share of the whole width (table/print.ts)
    const widths = [...html.matchAll(/<col style="width: ([\d.]+)%">/g)].map(([, w]) => Number(w));
    const characters = [29, 8, 10, 9];
    const all = characters.reduce((sum, each) => sum + each, 0);
    assert.deepEqual(
      widths,
      characters.map((each) => Number(((each / all) * 100).toFixed(2))),
    );
  });
});

suite("limits", () => {
  test("a block over the HTML limit fails, as a table does", () => {
    const items = Array.from({ length: 100 }, (_, i) => ({
      description: `Line ${String(i)}`,
      quantity: 1,
      unitPrice: "1",
    }));
    const block = invoice(items, "EUR", PLAIN);
    assert.ok(render(block).length > 2000);
    fails(() => render(block, { limits: { outputBytes: 2000 } }), "block-too-large");
  });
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
    const more = render(invoice([...items, ...items.slice(0, 1)], "EUR", PLAIN));
    assert.equal(more.match(/<table>/g)?.length, 2);
    assert.match(more, /<tr class="ps-lineitems-total">[^]*<\/table><\/div><\/div>$/);
    // each line once, in order, the last one alone in the second table
    const printed = rows(more);
    assert.equal(printed.length, 1001 + 1);
    assert.deepEqual(printed.slice(999, 1001), ["Line 999|1|€0.01|€0.01", "Line 0|1|€0.01|€0.01"]);
    assert.deepEqual(printed.at(-1), "Total|€10.01");
  });
});
