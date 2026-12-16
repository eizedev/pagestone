// The pivot block: pivotkit-core computes it, so its numbers are pivotkit's; the view passes
// pivotkit's normalize() with the limits for a view from outside, and every error issue fails the
// block at its place in the view; the grid prints through the table's chunks in the report's locale;
// limits on columns and cells; errors that hold no value or column name from the data.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  computePivot,
  encode,
  normalize,
  outsideLimits,
  reportLabels,
  toGrid,
} from "pivotkit-core";
import {
  jsonReader,
  PivotViewError,
  renderBlock,
  renderDocument,
  resolveLocale,
  type BlockContext,
  type LocaleSettings,
  type PivotBlock,
  type Table,
} from "../../../src/engine/index.ts";
import { escapeHtml } from "../../../src/engine/html/html.ts";
import { TABLE_CHUNK_ROWS } from "../../../src/engine/blocks/table/print.ts";
import { fails, headers, rows } from "./helpers.ts";

const SALES = [
  { region: "North", product: "Alpha", sold: "2026-01-05", units: 1200, price: 1.5 },
  { region: "North", product: "Beta", sold: "2026-02-14", units: 7, price: 2.25 },
  { region: "South", product: "Alpha", sold: "2026-02-20", units: 1, price: 10 },
  { region: "South", product: null, sold: "2026-01-02", units: 4, price: 0.1 },
];
const sales = jsonReader.read(JSON.stringify(SALES), { types: { sold: "date" } });

const BY_MONTH = {
  rows: ["Region"],
  cols: ["Month"],
  derived: [{ name: "Month", field: "Sold", by: "yearMonth" }],
  values: [{ field: "units", agg: "sum" }],
};

function render(
  block: Omit<PivotBlock, "type" | "data">,
  locale: LocaleSettings = { tag: "en-GB" },
  table: Table = sales,
  given: Partial<BlockContext> = {},
) {
  const context: BlockContext = {
    locale: resolveLocale(locale),
    data: (name) => new Map([["sales", table]]).get(name),
    ...given,
  };
  return renderBlock({ type: "pivot", data: "sales", ...block }, context);
}

/** The PivotViewError `run` throws. */
function viewError(run: () => unknown): PivotViewError {
  try {
    run();
  } catch (error) {
    if (error instanceof PivotViewError) return error;
    throw error;
  }
  assert.fail("no PivotViewError");
}

suite("numbers and locale", () => {
  test("the numbers are pivotkit's for the same rows and view, totals included", () => {
    const html = render({ view: BY_MONTH }, { tag: "de-CH" });
    const data = encode(SALES, { types: { sold: "date" } });
    const { view } = normalize(BY_MONTH, data, { limits: outsideLimits() });
    const labels = reportLabels("de-CH");
    const grid = toGrid(computePivot(data, view, { locale: "de-CH" }), { locale: "de-CH", labels });
    const expected = grid.rows
      .slice(grid.headerRows)
      .map((row) => row.flatMap((cell) => (cell === null ? [] : [cell.text])).join("|"));
    assert.deepEqual(rows(html), expected.map(escapeHtml));
    assert.deepEqual(rows(html), [
      "North|1&#39;200|7|1&#39;207",
      "South|4|1|5",
      "Gesamtergebnis|1&#39;204|8|1&#39;212",
    ]);
  });

  test("numbers in the locale of numbers, headings in the locale of dates, words in the language", () => {
    const html = render(
      { view: BY_MONTH },
      { language: "en-GB", numbers: "de-CH", dates: "fr-FR" },
    );
    assert.deepEqual(headers(html).slice(0, 4), [
      "Month",
      "janv. 2026",
      "févr. 2026",
      "Grand Total",
    ]);
    assert.deepEqual(rows(html).at(-1), "Grand Total|1&#39;204|8|1&#39;212");
  });

  test("the report's locale applies, not the view's own", () => {
    const view = { ...BY_MONTH, formatting: { locale: "fr-FR" } };
    assert.equal(render({ view }), render({ view: BY_MONTH }));
  });

  test("pivotkit's own text follows the locale of dates: headings as pivotkit shows them, text order", () => {
    const table: Table = {
      columns: ["n", "name", "v"],
      rows: [
        [1234.5, "Äpfel", 1000.5],
        [2, "Zebra", 2],
        [3, "Apfel", 3],
      ],
    };
    const locale = { language: "de-DE", numbers: "de-CH", dates: "sv-SE" };
    const view = (field: string) => ({ rows: [field], values: [{ field: "v", agg: "sum" }] });
    // a number on the rows is a heading, as plain as pivotkit writes it; the values are numbers
    assert.deepEqual(rows(render({ view: view("n") }, locale, table)).slice(0, 3), [
      "2|2.0",
      "3|3.0",
      "1234.5|1&#39;000.5",
    ]);
    // Swedish sorts Ä after Z
    assert.deepEqual(
      rows(render({ view: view("name") }, locale, table)).map((row) => row.split("|")[0]),
      ["Apfel", "Zebra", "Äpfel", "Gesamtergebnis"],
    );
  });
});

suite("formats and words", () => {
  test("dates, currencies and percentages in pivotkit's formats", () => {
    const view = {
      rows: ["product"],
      values: [
        { field: "price", agg: "sum", format: "currency:EUR" },
        { field: "price", agg: "sum", showAs: { type: "percentOfGrandTotal" } },
        { field: "sold", agg: "max" },
      ],
    };
    assert.deepEqual(rows(render({ view })), [
      "Alpha|€11.50|83.0%|20 Feb 2026",
      "Beta|€2.25|16.2%|14 Feb 2026",
      "(blank)|€0.10|0.7%|2 Jan 2026",
      "Grand Total|€13.85|100.0%|20 Feb 2026",
    ]);
  });

  test("the block's words over pivotkit's, escaped like every value from the data", () => {
    const view = { rows: ["region", "product"], values: [{ field: "units", agg: "sum" }] };
    const table: Table = {
      ...sales,
      rows: sales.rows.map((row, i) => (i ? row : ["<b>", ...row.slice(1)])),
    };
    const html = render(
      { view, labels: { total: "Subtotal <{label}>", grandTotal: "All", blank: "none" } },
      undefined,
      table,
    );
    assert.deepEqual(rows(html), [
      // a group of one row has no subtotal, as in pivotkit
      "&lt;b&gt;|Alpha|1,200",
      "North|Beta|7",
      "South|Alpha|1",
      "|none|4",
      "Subtotal &lt;South&gt;|5",
      "All|1,212",
    ]);
    assert.match(html, /<tr class="ps-pivot-subtotal"><td colspan="2">/);
    assert.match(html, /<tr class="ps-table-total"><td colspan="2">All<\/td>/);
  });

  test("a warning prints what pivotkit shows: an item that matches only by case selects nothing", () => {
    const view = {
      rows: ["region"],
      values: [{ field: "units", agg: "sum" }],
      filters: [{ field: "region", type: "include", items: ["north"] }],
    };
    assert.deepEqual(rows(render({ view })), ["Grand Total|0"]);
  });
});

suite("the view", () => {
  test("every error issue fails the block, at its place in the view, without names from the data", () => {
    const view = {
      rows: ["Secret"],
      values: [{ field: "units", agg: "evaluate" }],
      filters: [{ field: "a/b~c", type: "include", items: ["x"] }],
    };
    const error = viewError(() => render({ view }));
    assert.deepEqual([error.code, error.path], ["block-view", "/view/rows/0"]);
    assert.deepEqual(error.issues, [
      { code: "unknownField", path: "/view/rows/0" },
      { code: "unknownAggregator", path: "/view/values/0" },
      { code: "unknownField", path: "/view/filters/0" },
    ]);
    assert.doesNotMatch(error.message, /Secret|evaluate|units/);
  });

  test("an unknown key at the top of a view is named as written", () => {
    const error = viewError(() => render({ view: { "rows.0/x": ["region"] } }));
    assert.deepEqual(error.issues, [{ code: "unknownKey", path: "/view/rows.0~1x" }]);
  });

  test("a view holds names only: anything else is an issue, never code", () => {
    const view = {
      rows: [{ toString: "region" }],
      values: [{ field: "units", agg: "sum", format: "() => 1" }],
    };
    const error = viewError(() => render({ view }));
    assert.deepEqual(
      error.issues.map((issue) => issue.code),
      ["unknownField", "unknownFormat"],
    );
  });

  test("a view from outside has pivotkit's tighter limits", () => {
    const filters = Array.from({ length: 51 }, () => ({
      field: "region",
      type: "include",
      items: ["North"],
    }));
    const error = viewError(() => render({ view: { rows: ["region"], filters } }));
    assert.deepEqual([error.code, error.issues[0]?.code], ["block-view", "tooMany"]);
  });
});

suite("types and time zones", () => {
  test("a view made for another time zone fails; one for the request's prints", () => {
    const view = { ...BY_MONTH, formatting: { timeZone: "Europe/Zurich" } };
    const error = viewError(() => render({ view }));
    assert.deepEqual(error.issues, [
      { code: "timeZoneMismatch", path: "/view/formatting/timeZone" },
    ]);
    assert.match(render({ view }, { tag: "en-GB", timeZone: "Europe/Zurich" }), /Grand Total/);
  });

  test("columns keep the reader's types: a text that looks like a date is no date", () => {
    const text = jsonReader.read(JSON.stringify(SALES));
    const error = viewError(() => render({ view: BY_MONTH }, undefined, text));
    // the month is left out, so the columns name a field the data does not have
    assert.deepEqual(error.issues, [
      { code: "groupingNeedsDate", path: "/view/derived/0" },
      { code: "unknownField", path: "/view/cols/0" },
    ]);
  });

  test("a column of mixed values is text; a date with a time keeps its time", () => {
    const table: Table = {
      columns: ["kind", "at"],
      rows: [
        [1, { kind: "datetime", ms: Date.UTC(2026, 0, 5, 8, 30) }],
        ["one", { kind: "datetime", ms: Date.UTC(2026, 0, 5, 9, 45) }],
      ],
    };
    const view = { rows: ["kind"], values: [{ field: "at", agg: "min" }] };
    assert.deepEqual(rows(render({ view }, undefined, table)), [
      "1|5 Jan 2026, 08:30",
      "one|5 Jan 2026, 09:45",
      "Grand Total|5 Jan 2026, 08:30",
    ]);
  });
});

suite("data", () => {
  test("a data set the request does not have, or columns that differ only in case", () => {
    fails(
      () =>
        renderBlock(
          { type: "pivot", data: "none", view: {} },
          {
            locale: resolveLocale(),
            data: () => undefined,
          },
        ),
      "block-data-missing",
      "/data",
    );
    const table: Table = { columns: ["Region", "region"], rows: [["a", "b"]] };
    fails(
      () => render({ view: { rows: ["region"] } }, undefined, table),
      "block-column-case",
      "/data",
    );
  });
});

suite("limits", () => {
  test("more columns than a pivot prints fail as a whole", () => {
    const view = { rows: ["product"], cols: ["sold"], values: [{ field: "units", agg: "sum" }] };
    // the row labels, four dates and the grand total
    assert.equal(render({ view }).match(/<col /g)?.length, 1 + 4 + 1);
    fails(
      () => render({ view }, undefined, sales, { limits: { pivotColumns: 5 } }),
      "block-too-large",
      "/view",
    );
  });

  test("more rows than a pivot prints fail as a whole, subtotals counted", () => {
    const view = { rows: ["region", "product"], values: [{ field: "units", agg: "sum" }] };
    // four rows of data, two subtotals and the grand total
    assert.equal(rows(render({ view })).length, 7);
    fails(
      () => render({ view }, undefined, sales, { limits: { pivotRows: 6 } }),
      "block-too-large",
      "/view",
    );
  });

  test("more cells than a pivot prints fail before pivotkit builds the grid", () => {
    const view = { rows: ["region", "product"], values: [{ field: "units", agg: "sum" }] };
    fails(
      () => render({ view }, undefined, sales, { limits: { pivotCells: 10 } }),
      "block-too-large",
      "/view",
    );
  });

  test("a long pivot prints in chunks, each starting with the label of its group", () => {
    const length = TABLE_CHUNK_ROWS + 5;
    const table: Table = {
      columns: ["group", "item", "n"],
      rows: Array.from({ length }, (_, i) => [
        i < length - 1 ? "A" : "B",
        `Item ${String(i).padStart(5, "0")}`,
        1,
      ]),
    };
    const view = {
      rows: ["group", "item"],
      values: [{ field: "n", agg: "sum" }],
      totals: { rowSubtotals: false },
    };
    const html = render({ view }, undefined, table);
    assert.equal(html.match(/<table>/g)?.length, 2);
    const all = rows(html);
    assert.deepEqual(all.slice(0, 2), ["A|Item 00000|1", "|Item 00001|1"]);
    // the first row of the second chunk carries its group's label again
    assert.deepEqual(all.slice(TABLE_CHUNK_ROWS - 1, TABLE_CHUNK_ROWS + 1), [
      "|Item 00999|1",
      "A|Item 01000|1",
    ]);
  });
});

suite("in a document", () => {
  const document = (view: unknown) => {
    const block = { type: "pivot", data: "sales", view } as PivotBlock;
    const report = { schemaVersion: 1 as const, sections: [{ blocks: [block] }] };
    const context = { locale: resolveLocale({ tag: "en-GB" }), data: () => sales };
    return renderDocument({ report }, context);
  };

  test("the default template places the pivot with the blocks' stylesheet", async () => {
    const html = await document(BY_MONTH);
    assert.match(html, /<tr class="ps-table-total"><td>Grand Total<\/td>/);
    assert.match(html, /\.ps-pivot-subtotal td/);
  });

  test("a view that fails reaches the caller with its issues", async () => {
    await assert.rejects(document({ rows: ["Secret"] }), (error: unknown) => {
      assert.ok(error instanceof PivotViewError);
      assert.deepEqual(error.issues, [{ code: "unknownField", path: "/view/rows/0" }]);
      return true;
    });
  });
});
