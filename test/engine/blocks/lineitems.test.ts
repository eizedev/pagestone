// The line items block: the lines of an invoice with exact amounts. What it prints adds up digit for
// digit: the printed amounts of the lines to the printed net total, and the net total and the
// printed taxes to the printed total, in currencies of 0, 2 and 3 digits.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { addDecimal, parseDecimal, type Decimal } from "../../../src/engine/decimal/decimal.ts";
import { budgetCounter, printBudget } from "../../../src/engine/budget.ts";
import {
  renderBlock,
  ReportTooLargeError,
  resolveLocale,
  type BlockContext,
  type LineItemsBlock,
} from "../../../src/engine/index.ts";
import { fails, rows } from "./helpers.ts";

const context: BlockContext = { locale: resolveLocale({ tag: "en-GB" }), data: () => undefined };
const render = (block: LineItemsBlock, given: Partial<BlockContext> = {}) =>
  renderBlock(block, { ...context, ...given });

/** The words of an invoice without tax, and with it. */
const PLAIN = {
  description: "Description",
  quantity: "Quantity",
  unitPrice: "Unit price",
  amount: "Amount",
  total: "Total",
};
const LABELS = { ...PLAIN, taxRate: "VAT", net: "Net", tax: "VAT {rate}" };

const invoice = (
  items: LineItemsBlock["items"],
  currency = "EUR",
  labels: LineItemsBlock["labels"] = LABELS,
): LineItemsBlock => ({ type: "lineitems", currency, labels, items });

/** The amount a cell shows, read back as a decimal: its digits, its point and its minus. */
function shown(cell: string): Decimal {
  const text = cell.replace(/[^\d.-]/g, "");
  return parseDecimal(text) ?? assert.fail(`${cell} is no amount`);
}

const sum = (cells: readonly string[]) =>
  cells.map(shown).reduce((all, value) => addDecimal(all, value), { units: 0n, scale: 0 });

/** Fails unless the printed amounts add up: lines to net, net and taxes to the total. */
function addsUp(html: string, lines: number): void {
  const cells = rows(html).map((row) => row.split("|"));
  const amounts = cells.map((row) => row.at(-1) ?? "");
  const [net = "", ...rest] = amounts.slice(lines);
  const total = rest.pop() ?? "";
  assert.deepEqual(shown(net), sum(amounts.slice(0, lines)), "the lines add up to the net total");
  assert.deepEqual(shown(total), sum([net, ...rest]), "net and taxes add up to the total");
}

suite("amounts", () => {
  test("each line is its quantity times its price, the net total, the tax of each rate and the total", () => {
    const html = render(
      invoice([
        { description: "Consulting", quantity: "8", unit: "h", unitPrice: "120.00", taxRate: 19 },
        { description: "Book", quantity: 3, unitPrice: "0.335", taxRate: "7" },
        {
          description: "Power",
          quantity: "100",
          unit: "kWh",
          unitPrice: "0.0125",
          taxRate: "19.0",
        },
      ]),
    );
    assert.deepEqual(rows(html), [
      "Consulting|8 h|€120.00|19%|€960.00",
      // 3 times 0.335 is 1.005, rounded half away from zero; the price keeps its own digits
      "Book|3|€0.335|7%|€1.01",
      "Power|100 kWh|€0.0125|19%|€1.25",
      "Net|€962.26",
      // 7% of 1.01 is 0.0707; 19 and 19.0 are one rate, 19% of 961.25 is 182.6375
      "VAT 7%|€0.07",
      "VAT 19%|€182.64",
      "Total|€1,144.97",
    ]);
  });
});

suite("rounding", () => {
  test("the printed amounts add up digit for digit, also where each line rounds", () => {
    // three lines of 0.335 round to 0.34 each; the net total adds the rounded amounts, 1.02,
    // never the exact 1.005 shown as 1.01
    const thirds = Array.from({ length: 3 }, () => ({
      description: "Part",
      quantity: 1,
      unitPrice: "0.335",
      taxRate: "19",
    }));
    const html = render(invoice(thirds));
    assert.deepEqual(rows(html).slice(3), ["Net|€1.02", "VAT 19%|€0.19", "Total|€1.21"]);
    addsUp(html, 3);
  });

  test("the tax of each rate is rounded before the total adds it", () => {
    // 7% of 0.50 is 0.035 and 19% is 0.095: rounded, 0.04 and 0.10, so the total is 1.14; the exact
    // taxes would make it 1.13, a cent less than the printed amounts add up to
    const half = { description: "Part", quantity: 1, unitPrice: "0.50" };
    const html = render(
      invoice([
        { ...half, taxRate: 7 },
        { ...half, taxRate: 19 },
      ]),
    );
    assert.deepEqual(rows(html).slice(2), [
      "Net|€1.00",
      "VAT 7%|€0.04",
      "VAT 19%|€0.10",
      "Total|€1.14",
    ]);
    addsUp(html, 2);
  });
});

suite("amounts in other currencies, and many of them", () => {
  test("currencies of 0 and 3 digits, and a credit line below zero", () => {
    const items = [
      { description: "Item", quantity: "2.5", unitPrice: "333.3", taxRate: "10" },
      { description: "Credit", quantity: "-1", unitPrice: "99.99", taxRate: "10" },
      { description: "Fee", quantity: "1", unitPrice: "0.5" },
    ];
    const yen = render(invoice(items, "JPY"));
    // 833.25 rounds to 833 yen, -99.99 to -100, 0.5 to 1
    assert.deepEqual(
      rows(yen)
        .slice(0, 3)
        .map((row) => row.split("|").at(-1)),
      ["JP¥833", "-JP¥100", "JP¥1"],
    );
    addsUp(yen, 3);
    const dinar = render(invoice(items, "KWD"));
    assert.match(rows(dinar)[0] ?? "", /KWD\s?833\.250$/);
    addsUp(dinar, 3);
  });

  test("many lines of awkward prices still add up", () => {
    // a fixed sequence, so the test is the same on every run
    const items = Array.from({ length: 200 }, (_, i) => ({
      description: `Line ${String(i)}`,
      quantity: String(1 + (i % 7) / 4),
      unitPrice: `${String(i % 13)}.${String((i * 37) % 1000).padStart(3, "0")}`,
      taxRate: ["0", "7", "19", "7.7"][i % 4] ?? "0",
    }));
    addsUp(render(invoice(items)), items.length);
  });
});

suite("words and columns", () => {
  test("without tax rates: no tax column and only the total", () => {
    const html = render(
      invoice([{ description: "Fee", quantity: 1, unitPrice: "10" }], "EUR", PLAIN),
    );
    assert.deepEqual(rows(html), ["Fee|1|€10.00|€10.00", "Total|€10.00"]);
    assert.equal(html.match(/<th[ >]/g)?.length, 4);
  });

  test("a taxed line needs the words for its rate, its net total and its tax", () => {
    const item = { description: "Fee", quantity: 1, unitPrice: "10", taxRate: 19 };
    for (const missing of ["taxRate", "net", "tax"] as const) {
      const labels = { ...LABELS, [missing]: undefined };
      fails(() => render(invoice([item], "EUR", labels)), "block-value", "/labels");
    }
  });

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

  test("a line without a tax rate leaves its rate empty beside taxed lines", () => {
    const html = render(
      invoice([
        { description: "Fee", quantity: 1, unitPrice: "10", taxRate: 19 },
        { description: "Stamp", quantity: 1, unitPrice: "1" },
      ]),
    );
    assert.deepEqual(rows(html).slice(0, 2), ["Fee|1|€10.00|19%|€10.00", "Stamp|1|€1.00||€1.00"]);
  });

  test("a whole tax rate prints in full, also where it ends in zero", () => {
    const item = { description: "Fee", quantity: 1, unitPrice: "100" };
    const html = render(
      invoice([
        { ...item, taxRate: "10" },
        { ...item, taxRate: "20.00" },
      ]),
    );
    assert.deepEqual(
      rows(html).map((row) => row.split("|")[3] ?? row.split("|")[0]),
      ["10%", "20%", "Net", "VAT 10%", "VAT 20%", "Total"],
    );
  });

  test("each column is as wide as its longest text, the heading included", () => {
    const description = "A description of thirty chars";
    const html = render(invoice([{ description, quantity: 1, unitPrice: "10" }], "EUR", PLAIN));
    // the share of each column, as the table measures it: 29, "Quantity" 8, "Unit price" 10, and
    // "Amount" or "€10.00", 6, characters
    const widths = [...html.matchAll(/<col style="width: ([\d.]+)%">/g)].map(([, w]) => Number(w));
    const characters = [description.length, 8, 10, 6];
    const all = characters.reduce((sum, each) => sum + each, 0);
    assert.deepEqual(
      widths,
      characters.map((each) => Number(((each / all) * 100).toFixed(2))),
    );
  });

  test("with several rates, the tax label names the rate", () => {
    const item = { description: "Fee", quantity: 1, unitPrice: "10", taxRate: 19 };
    const labels = { ...LABELS, tax: "VAT" };
    // one rate needs no {rate}; two rows of the same label would not tell the rates apart
    assert.deepEqual(rows(render(invoice([item], "EUR", labels))).at(-2), "VAT|€1.90");
    const two = invoice([item, { ...item, taxRate: 7 }], "EUR", labels);
    fails(() => render(two), "block-value", "/labels/tax");
  });

  test("every word and every description is escaped", () => {
    const html = render(
      invoice(
        [{ description: "<b>Fee</b>", quantity: 1, unit: "&", unitPrice: "1", taxRate: 5 }],
        "EUR",
        {
          ...LABELS,
          tax: '<script>"{rate}"</script>',
        },
      ),
    );
    assert.doesNotMatch(html, /<b>|<script>/);
    assert.match(html, /&lt;b&gt;Fee&lt;\/b&gt;/);
    assert.match(html, /1 &amp;/);
    assert.match(html, /&lt;script&gt;&quot;5%&quot;&lt;\/script&gt;/);
  });

  test("amounts follow the locale of numbers", () => {
    const german = { ...context, locale: resolveLocale({ tag: "de-DE" }) };
    const html = render(
      invoice([{ description: "x", quantity: "1.5", unitPrice: "1000", taxRate: "7.7" }]),
      german,
    );
    assert.deepEqual(rows(html)[0]?.split("|").slice(1), [
      "1,5",
      "1.000,00 €",
      "7,7 %",
      "1.500,00 €",
    ]);
  });
});

suite("errors", () => {
  test("a tax rate outside 0 to 100, or a value that is no decimal, fails at its field", () => {
    const item = { description: "x", quantity: 1, unitPrice: "1" };
    fails(
      () => render(invoice([item, { ...item, taxRate: -1 }])),
      "block-value",
      "/items/1/taxRate",
    );
    fails(
      () => render(invoice([{ ...item, taxRate: "100.01" }])),
      "block-value",
      "/items/0/taxRate",
    );
    fails(
      () => render(invoice([{ ...item, quantity: "1,5" }])),
      "block-value",
      "/items/0/quantity",
    );
    fails(
      () => render(invoice([{ ...item, unitPrice: Infinity }])),
      "block-value",
      "/items/0/unitPrice",
    );
  });

  test("a number holds no more digits than decimal text: 30 before the point, 20 after", () => {
    const item = { description: "x", quantity: 1e29, unitPrice: 1e-20 };
    assert.match(render(invoice([item], "EUR", PLAIN)), /1,000,000,000\.00/);
    for (const [field, value] of [
      ["quantity", 1e30],
      ["quantity", 1e300],
      ["unitPrice", 1e-21],
      ["unitPrice", 5e-324],
    ] as const) {
      fails(
        () => render(invoice([{ ...item, [field]: value }], "EUR", PLAIN)),
        "block-value",
        `/items/0/${field}`,
      );
    }
  });

  test("a currency code that names no currency fails at the currency", () => {
    fails(
      () => render(invoice([{ description: "x", quantity: 1, unitPrice: "1" }], "XYZ")),
      "block-format",
      "/currency",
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
