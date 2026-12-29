// The pivot block: pivotkit-core computes it, so its numbers are pivotkit's; the grid prints in the
// report's locale, with pivotkit's formats and words or the block's; and it reaches the caller
// through the document pipeline. pivot-view.test.ts has the view, the data and the limits.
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
  describeError,
  PivotViewError,
  renderDocument,
  resolveLocale,
  type PivotBlock,
  type Table,
} from "../../../src/engine/index.ts";
import { escapeHtml } from "../../../src/engine/html/html.ts";
import { headers, rows } from "./helpers.ts";
import { BY_MONTH, render, sales, SALES } from "./pivot-helpers.ts";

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
});

suite("text in the locale of dates", () => {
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
    // a number on the rows is a heading, ungrouped, with the decimal mark of the locale of dates;
    // the values are numbers
    assert.deepEqual(rows(render({ view: view("n") }, locale, table)).slice(0, 3), [
      "2|2.0",
      "3|3.0",
      "1234,5|1&#39;000.5",
    ]);
    // Swedish sorts Ä after Z
    assert.deepEqual(
      rows(render({ view: view("name") }, locale, table)).map((row) => row.split("|")[0]),
      ["Apfel", "Zebra", "Äpfel", "Gesamtergebnis"],
    );
  });
});

suite("a list of distinct numbers", () => {
  const table: Table = {
    columns: ["team", "target"],
    rows: [
      ["A", 99.5],
      ["A", 99.5],
      ["B", 1000],
      ["B", 2.5],
    ],
  };
  const lists = (tag: string, format?: string) => {
    const values = [{ field: "target", agg: "listUnique", ...(format && { format }) }];
    return rows(render({ view: { rows: ["team"], values } }, { tag }, table)).slice(0, 2);
  };

  test("has the decimal mark of the locale, and a semicolon between where that is a comma", () => {
    assert.deepEqual(lists("de-DE"), ["A|99,5", "B|2,5; 1000"]);
    assert.deepEqual(lists("en-GB"), ["A|99.5", "B|2.5, 1000"]);
  });

  test("prints a single number in the format of the value, and more of them as they are", () => {
    assert.deepEqual(lists("de-DE", "percent100:2"), ["A|99,50\u00a0%", "B|2,5; 1000"]);
    assert.deepEqual(lists("en-GB", "percent100:2"), ["A|99.50%", "B|2.5, 1000"]);
    assert.deepEqual(lists("de-DE", "text"), ["A|99,5", "B|2,5; 1000"]);
  });
});

test("a text filter on the label finds a number as it prints, and with a point", () => {
  const table: Table = {
    columns: ["price", "v"],
    rows: [
      [1234.5, 1],
      [10, 2],
    ],
  };
  const found = (value: string, tag: string) => {
    const filters = [{ field: "price", type: "text", op: "contains", value, on: "label" }];
    const view = { rows: ["price"], values: [{ field: "v", agg: "sum" }], filters };
    return rows(render({ view }, { tag }, table)).slice(0, -1);
  };
  assert.deepEqual(found("4,5", "de-DE"), ["1234,5|1"]);
  assert.deepEqual(found("4.5", "de-DE"), ["1234,5|1"]);
  assert.deepEqual(found("4,5", "en-GB"), []);
});

suite("month and day names", () => {
  /** The row labels of a pivot of `items` on the rows, sorted as `sort` says. */
  const labelsOf = (items: readonly string[], sort?: object, locale = { tag: "en-GB" }) => {
    const table: Table = { columns: ["month", "v"], rows: items.map((item, i) => [item, i]) };
    const view = { rows: ["month"], values: [{ field: "v", agg: "sum" }], sort };
    return rows(render({ view }, locale, table)).map((row) => row.split("|")[0]);
  };

  test("month names print in calendar order without a sort, English and German", () => {
    assert.deepEqual(labelsOf(["Mar", "Feb", "Jan"]), ["Jan", "Feb", "Mar", "Grand Total"]);
    assert.deepEqual(labelsOf(["Mär", "Feb", "Jan", "Mai"], undefined, { tag: "de-DE" }), [
      "Jan",
      "Feb",
      "Mär",
      "Mai",
      "Gesamtergebnis",
    ]);
  });

  test("a label sort keeps A to Z, and so does a field with an item that is no name", () => {
    const byLabel = [{ field: "month", by: "label" }];
    assert.deepEqual(labelsOf(["Mar", "Feb", "Jan"], byLabel), [
      "Feb",
      "Jan",
      "Mar",
      "Grand Total",
    ]);
    assert.deepEqual(labelsOf(["Mar", "Feb", "Jan", "Foo"]), [
      "Feb",
      "Foo",
      "Jan",
      "Mar",
      "Grand Total",
    ]);
  });

  test("a custom sort without items keeps the calendar, and sorts another field by label", () => {
    const custom = (order: string) => [{ field: "month", by: "custom", order }];
    const cases: [string[], string, string[]][] = [
      [["Mar", "Feb", "Jan"], "asc", ["Jan", "Feb", "Mar"]],
      [["Mar", "Feb", "Jan"], "desc", ["Mar", "Feb", "Jan"]],
      [["b", "c", "a"], "asc", ["a", "b", "c"]],
      [["b", "c", "a"], "desc", ["c", "b", "a"]],
    ];
    for (const [items, order, printed] of cases) {
      assert.deepEqual(labelsOf(items, custom(order)), [...printed, "Grand Total"]);
    }
  });
});

suite("the label of a subtotal", () => {
  test("the block's label of a subtotal stands where pivotkit's would, and nowhere else", () => {
    // subtotals on both axes, beside columns that each carry the name of a value
    const given = {
      rows: ["product", "sold"],
      cols: ["region", "units"],
      values: [
        { field: "units", agg: "sum" },
        { field: "price", agg: "sum" },
      ],
      totals: { rowSubtotals: true, colSubtotals: true },
    };
    const total = "$& {label} of {label}, {other}";
    const html = render({ view: given, labels: { total } }, undefined, undefined, {
      limits: { pivotValueColumns: 100 },
    });
    const data = encode(SALES, { types: { sold: "date" } });
    const { view } = normalize(given, data, { limits: outsideLimits() });
    const labels = { ...reportLabels("en-GB"), total };
    const grid = toGrid(computePivot(data, view, { locale: "en-GB" }), { locale: "en-GB", labels });
    const texts = (from: number, to?: number) =>
      grid.rows.slice(from, to).flatMap((cells) => cells.flatMap((cell) => cell?.text ?? []));
    assert.deepEqual(headers(html), texts(0, grid.headerRows).map(escapeHtml));
    const printed = rows(html).flatMap((row) => row.split("|"));
    const words = (all: readonly string[]) => all.filter((text) => /[a-z]/i.test(text));
    assert.deepEqual(words(printed), words(texts(grid.headerRows)).map(escapeHtml));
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

  test("a view that fails reaches the caller with each issue at its place in the request", async () => {
    await assert.rejects(document({ rows: ["Secret"], cols: ["Hidden"] }), (error: unknown) => {
      assert.ok(error instanceof PivotViewError);
      assert.equal(error.path, "/sections/0/blocks/0/view/rows/0");
      const problem = describeError(error);
      assert.deepEqual(problem?.issues, [
        { code: "unknownField", path: "/report/sections/0/blocks/0/view/rows/0" },
        { code: "unknownField", path: "/report/sections/0/blocks/0/view/cols/0" },
      ]);
      // the names in the view are the data's columns: no problem repeats them
      assert.doesNotMatch(JSON.stringify(problem), /Secret|Hidden/);
      return true;
    });
  });

  test("a view in a column has its issues' paths through the column", async () => {
    const block = { type: "pivot", data: "sales", view: { rows: ["Secret"] } } as PivotBlock;
    const columns = { type: "columns" as const, columns: [{ blocks: [] }, { blocks: [block] }] };
    const report = { schemaVersion: 1 as const, sections: [{ blocks: [columns] }] };
    const context = { locale: resolveLocale({ tag: "en-GB" }), data: () => sales };
    await assert.rejects(renderDocument({ report }, context), (error: unknown) => {
      assert.deepEqual(describeError(error)?.issues, [
        {
          code: "unknownField",
          path: "/report/sections/0/blocks/0/columns/1/blocks/0/view/rows/0",
        },
      ]);
      return true;
    });
  });
});
