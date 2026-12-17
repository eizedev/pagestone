// The address and key-value blocks: lines and pairs as HTML, every word escaped, numbers and dates
// in the report's locale and time zone.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { budgetCounter, printBudget } from "../../../src/engine/budget.ts";
import {
  renderBlock,
  resolveLocale,
  type Block,
  type BlockContext,
  type KeyValuePair,
} from "../../../src/engine/index.ts";
import { fails } from "./helpers.ts";

const context: BlockContext = { locale: resolveLocale({ tag: "en-GB" }), data: () => undefined };
const render = (block: Block, given: Partial<BlockContext> = {}) =>
  renderBlock(block, { ...context, ...given });

/** The value each pair of a key-value block prints, in order. */
const values = (html: string) => [...html.matchAll(/<dd>(.*?)<\/dd>/g)].map(([, value]) => value);
const pairs = (...items: KeyValuePair[]): Block => ({ type: "keyvalue", items });

suite("address", () => {
  test("each line escaped, with a break between lines, and the label above them", () => {
    assert.equal(
      render({ type: "address", label: "Bill to", lines: ["Example <Ltd>", "", "1 Main Street"] }),
      '<div class="ps-address"><div class="ps-address-label">Bill to</div><address>Example &lt;Ltd&gt;<br><br>1 Main Street</address></div>',
    );
    assert.equal(
      render({ type: "address", lines: ["One line"] }),
      '<div class="ps-address"><address>One line</address></div>',
    );
  });
});

suite("key-value pairs", () => {
  test("text as it is, escaped; a number in the locale of numbers", () => {
    const html = render(
      pairs({ label: "<Number>", value: "2026-001 & more" }, { label: "Items", value: 1234.5 }),
    );
    assert.match(html, /<dt>&lt;Number&gt;<\/dt><dd>2026-001 &amp; more<\/dd>/);
    assert.deepEqual(values(html), ["2026-001 &amp; more", "1,234.5"]);
  });

  test("with a number format, text is an exact decimal; with a date format, a date", () => {
    const german = { locale: resolveLocale({ tag: "de-DE" }) };
    const html = render(
      pairs(
        {
          label: "Due",
          value: "12345678901234567890.125",
          number: { style: "currency", currency: "EUR" },
        },
        { label: "Date", value: "2026-12-31", date: { style: "long" } },
        { label: "Printed", value: "2026-12-31T23:30", date: { style: "short" } },
      ),
      german,
    );
    assert.deepEqual(values(html), [
      "12.345.678.901.234.567.890,13 €",
      "31. Dezember 2026",
      "31.12.26, 23:30",
    ]);
  });

  test("a time with an offset shows as the wall clock of the report's time zone", () => {
    const zurich = { locale: resolveLocale({ tag: "en-GB", timeZone: "Europe/Zurich" }) };
    const html = render(pairs({ label: "Made", value: "2026-12-31T23:30Z", date: {} }), zurich);
    assert.deepEqual(values(html), ["1 Jan 2027, 00:30"]);
  });
});

suite("key-value errors and the budget", () => {
  test("a value that is not what its format reads fails at the pair's field", () => {
    fails(
      () => render(pairs({ label: "x", value: "12,50", number: {} })),
      "block-value",
      "/items/0/value",
    );
    fails(
      () => render(pairs({ label: "x", value: 5e-324, number: {} })),
      "block-value",
      "/items/0/value",
    );
    fails(
      () => render(pairs({ label: "x", value: "31.12.2026", date: {} })),
      "block-value",
      "/items/0/value",
    );
    fails(
      () => render(pairs({ label: "x", value: "2026-02-30", date: {} })),
      "block-value",
      "/items/0/value",
    );
    fails(
      () => render(pairs({ label: "x", value: 20261231, date: {} })),
      "block-value",
      "/items/0/value",
    );
    fails(
      () => render(pairs({ label: "x", value: "1", number: {}, date: {} })),
      "block-format",
      "/items/0",
    );
    fails(
      () => render(pairs({ label: "x", value: "1", number: { style: "currency" } })),
      "block-format",
      "/items/0/number",
    );
  });

  test("each pair counts two cells of the print budget", () => {
    const budget = budgetCounter(printBudget({ printedCells: 4 }));
    render(pairs({ label: "a", value: "1" }, { label: "b", value: "2" }), { budget });
    assert.equal(budget.room("printedCells"), 0);
    assert.throws(() => render(pairs({ label: "c", value: "3" }), { budget }), {
      code: "report-too-large",
    });
  });
});
