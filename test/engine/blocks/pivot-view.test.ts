// The pivot block's view: it passes pivotkit's normalize() with the limits for a view from outside,
// and every error issue fails the block at its place in the view, without names from the data. The
// data keeps its reader's types and time zone; limits on columns, rows and cells.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  jsonReader,
  renderBlock,
  ReportTooLargeError,
  resolveLocale,
  type Table,
} from "../../../src/engine/index.ts";
import { budgetCounter, printBudget } from "../../../src/engine/budget.ts";
import { TABLE_CHUNK_ROWS } from "../../../src/engine/blocks/table/print.ts";
import { aggregatedFor } from "../../../src/engine/blocks/pivot/pivot.ts";
import { fails, rows } from "./helpers.ts";
import { BY_MONTH, render, sales, SALES, viewError } from "./pivot-helpers.ts";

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
  test("more columns of values than a pivot prints fail as a whole; labels and totals do not count", () => {
    const view = { rows: ["product"], cols: ["sold"], values: [{ field: "units", agg: "sum" }] };
    // the row labels, then four columns of dates and the grand total
    assert.equal(render({ view }).match(/<col /g)?.length, 1 + 4 + 1);
    const at = render({ view }, undefined, sales, { limits: { pivotValueColumns: 4 } });
    assert.equal(at.match(/<col /g)?.length, 6);
    fails(
      () => render({ view }, undefined, sales, { limits: { pivotValueColumns: 3 } }),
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
});

// two regions of three products by two months, with subtotals and three values
const products: Table = {
  columns: ["region", "product", "month", "units", "price"],
  rows: ["N", "S"].flatMap((region) =>
    ["a", "b", "c"].flatMap((product) =>
      ["M1", "M2"].map((month) => [region, region + product, month, 1, 2]),
    ),
  ),
};

/** 9 rows by 9 columns of items under one group. */
const grid: Table = {
  columns: ["group", "row", "column", "n"],
  rows: Array.from({ length: 81 }, (_, i) => [
    "G",
    `R${String(Math.floor(i / 9))}`,
    `C${String(i % 9)}`,
    1,
  ]),
};

/** The grid's items under their one group, collapsed. */
const collapsedGrid = {
  rows: ["group", "row"],
  cols: ["column"],
  values: [{ field: "n", agg: "sum" }],
  collapsed: { rows: [["G"]] },
};

suite("pivotkit's aggregated cells", () => {
  test("are bound no tighter than the grid: a pivot prints at the cells it has", () => {
    const view = {
      rows: ["region", "product"],
      cols: ["month"],
      values: [
        { field: "units", agg: "sum" },
        { field: "price", agg: "average" },
        { field: "units", agg: "count" },
      ],
    };
    const at = render({ view }, undefined, products, { limits: { pivotCells: 121 } });
    assert.ok(rows(at).length > 6);
    fails(
      () => render({ view }, undefined, products, { limits: { pivotCells: 120 } }),
      "block-too-large",
      "/view",
    );
  });

  test("stop a pivot whose groups pair into more cells than it prints, also when collapsed", () => {
    // 81 pairs, each a cell pivotkit aggregates, though the collapsed pivot prints a few
    const view = collapsedGrid;
    assert.ok(render({ view }, undefined, grid, { limits: { pivotCells: 81 } }).includes("<table"));
    fails(
      () => render({ view }, undefined, grid, { limits: { pivotCells: 80 } }),
      "block-too-large",
      "/view",
    );
  });

  test("are read as cells up to pivotkit's own ceiling, that one included", () => {
    // one field on the rows: two levels per pair; pivotkit's ceiling is 2,000,000
    const view = { rows: ["r"], cols: [], values: [{ field: "n", agg: "sum" }] } as const;
    assert.deepEqual(aggregatedFor(view, 1_000_000), { pivotCells: 2_000_000, byCells: true });
    assert.deepEqual(aggregatedFor(view, 1_000_001), { pivotCells: 2_000_000, byCells: false });
  });

  test("count against the print budget when the budget's room set their bound", () => {
    const budget = budgetCounter(printBudget({ printedCells: 80 }));
    assert.throws(
      () => render({ view: collapsedGrid }, undefined, grid, { budget }),
      (error) => {
        assert.ok(error instanceof ReportTooLargeError);
        assert.equal(error.setting, "printedCells");
        return true;
      },
    );
  });
});

suite("default limits", () => {
  test("a pivot within the printed cells renders with the default limits, subtotals and all", () => {
    // 600 rows of labels in 2 levels by 11 columns: about 7,900 printed cells, but pivotkit
    // aggregates each cell once per level of subtotal, several times as many
    const wide: Table = {
      columns: ["region", "product", "month", "units"],
      rows: Array.from({ length: 6600 }, (_, i) => {
        const product = Math.floor(i / 11);
        return [`R${String(product % 20)}`, `P${String(product)}`, `M${String((i % 11) + 10)}`, 1];
      }),
    };
    const view = {
      rows: ["region", "product"],
      cols: ["month"],
      values: [{ field: "units", agg: "sum" }],
    };
    assert.ok(rows(render({ view }, undefined, wide)).length > 600);
  });

  test("a pivot prints 12 months and their total by default, not 13 months", () => {
    // one column per month on the columns, and the grand total
    const months = (count: number): Table => ({
      columns: ["region", "month", "units"],
      rows: Array.from({ length: count }, (_, i) => ["North", `M${String(i + 10)}`, i]),
    });
    const view = { rows: ["region"], cols: ["month"], values: [{ field: "units", agg: "sum" }] };
    assert.equal(render({ view }, undefined, months(12)).match(/<col /g)?.length, 1 + 12 + 1);
    fails(() => render({ view }, undefined, months(13)), "block-too-large", "/view");
  });
});

suite("long pivots", () => {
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
