// The table block: columns, sorting, the row limit, formats, the exact total row, chunks for long
// tables, and errors that name the block's field and no value or column name from the data.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  csvReader,
  jsonReader,
  renderBlock,
  resolveLocale,
  type BlockContext,
  type Table,
  type TableBlock,
} from "../../../src/engine/index.ts";
import { TABLE_CHUNK_ROWS } from "../../../src/engine/blocks/table/print.ts";
import { fails, headers, rows } from "./helpers.ts";

const services = jsonReader.read(
  JSON.stringify([
    { service: "Web", uptime: 99.95, cost: 0.1, checked: "2026-12-01", note: "<b>ok</b>" },
    { service: "Item 10", uptime: null, cost: 0.2, checked: "2026-11-03", note: "" },
    { service: "Mail", uptime: 98.5, cost: 3, checked: null, note: true },
    { service: "Item 9", uptime: 99.5, cost: null, checked: "2026-01-31", note: "x" },
  ]),
  { types: { checked: "date" } },
);

function render(block: Omit<TableBlock, "type" | "data">, table: Table = services, given = {}) {
  const context: BlockContext = {
    locale: resolveLocale({ tag: "en-GB" }),
    data: (name) => new Map([["services", table]]).get(name),
    ...given,
  };
  return renderBlock({ type: "table", data: "services", ...block }, context);
}

suite("columns and formats", () => {
  test("without columns: every column under its name, values as the data holds them, escaped", () => {
    const html = render({});
    assert.deepEqual(headers(html), ["service", "uptime", "cost", "checked", "note"]);
    assert.deepEqual(rows(html)[0], "Web|99.95|0.1|1 Dec 2026|&lt;b&gt;ok&lt;/b&gt;");
    assert.deepEqual(rows(html)[2], "Mail|98.5|3||true");
  });

  test("the columns chosen, with their labels and number and date formats", () => {
    const html = render({
      columns: [
        { column: "checked", label: "Checked", date: { style: "short" } },
        { column: "uptime", label: "Uptime", number: { style: "percent", digits: 1 } },
      ],
    });
    assert.deepEqual(headers(html), ["Checked", "Uptime"]);
    assert.deepEqual(rows(html), [
      "01/12/2026|100.0%",
      "03/11/2026|",
      "|98.5%",
      "31/01/2026|99.5%",
    ]);
  });

  test("a column of numbers aligns right, header included; widths are the same in every chunk", () => {
    const html = render({ columns: [{ column: "service" }, { column: "cost" }] });
    assert.match(html, /<th>service<\/th><th class="ps-number">cost<\/th>/);
    assert.match(html, /<td class="ps-number">0\.1<\/td>/);
    assert.match(html, /<colgroup><col style="width: \d+\.\d\d%"><col style="width: \d+\.\d\d%">/);
  });
});

suite("sorting and the row limit", () => {
  test("text in the order of the report's language, numbers inside text by value", () => {
    const html = render({ columns: [{ column: "service" }], sort: [{ column: "service" }] });
    assert.deepEqual(rows(html), ["Item 9", "Item 10", "Mail", "Web"]);
  });

  test("descending, with empty values last in either order, and stable for equal keys", () => {
    const columns = [{ column: "service" }];
    const down = render({ columns, sort: [{ column: "uptime", order: "descending" }] });
    assert.deepEqual(rows(down), ["Web", "Item 9", "Mail", "Item 10"]);
    const up = render({ columns, sort: [{ column: "checked" }] });
    assert.deepEqual(rows(up), ["Item 9", "Item 10", "Web", "Mail"]);
  });

  test("the limit keeps the first rows after sorting", () => {
    const html = render({ columns: [{ column: "service" }], sort: [{ column: "cost" }], limit: 2 });
    assert.deepEqual(rows(html), ["Web", "Item 10"]);
  });
});

suite("the total row", () => {
  test("the exact sum of the rows shown, in the column's format, after the label", () => {
    const html = render({
      columns: [{ column: "service" }, { column: "cost", number: { digits: 2 } }],
      total: { label: "Total", columns: ["cost"] },
    });
    assert.equal(rows(html).at(-1), "Total|3.30");
    assert.match(html, /<tr class="ps-table-total">/);
    const limited = render({
      columns: [{ column: "service" }, { column: "cost" }],
      limit: 2,
      total: { label: "Σ", columns: ["cost"] },
    });
    assert.equal(rows(limited).at(-1), "Σ|0.3");
  });

  test("the label aligns left in a column of numbers, and a column named twice adds up once", () => {
    const html = render({
      columns: [{ column: "uptime" }, { column: "cost" }],
      total: { label: "Total", columns: ["cost", "cost"] },
    });
    assert.match(html, /<tr class="ps-table-total"><td>Total<\/td><td class="ps-number">3.3<\/td>/);
  });

  test("a total of a column that is not shown, or that holds text, fails at its place", () => {
    fails(
      () => render({ columns: [{ column: "service" }], total: { label: "T", columns: ["cost"] } }),
      "block-column-missing",
      "/total/columns/0",
    );
    fails(
      () => render({ total: { label: "T", columns: ["cost", "note"] } }),
      "block-value",
      "/total/columns/1",
    );
  });
});

suite("a total over text", () => {
  test("of a CSV column names the row and the types it needs", () => {
    const read = (types = {}) =>
      csvReader.read("service,cost\nWeb,0.1\nMail,\nDNS,0.2\n", { types });
    const total = { label: "T", columns: ["cost"] };
    // sorted, the first row shown is row 3 of the data set; its text is no number until typed
    assert.throws(
      () => render({ total, sort: [{ column: "service" }] }, read()),
      (error: Error) => {
        assert.match(error.message, /^Row 3 holds text, not a number\. .*types/);
        return true;
      },
    );
    const empty = csvReader.read("service,cost\nWeb,\n", {});
    assert.throws(
      () => render({ total }, empty),
      (error: Error) => {
        assert.match(error.message, /^Row 1 holds empty text.* left out\.$/);
        return true;
      },
    );
    // true or false, and dates, get no hint at types: no type turns them into numbers
    const flags = jsonReader.read(JSON.stringify([{ cost: 1 }, { cost: true }]), {});
    assert.throws(
      () => render({ total }, flags),
      (error: Error) => {
        assert.equal(error.message, "Row 2 holds true or false, not a number.");
        return true;
      },
    );
    const html = render({ total }, read({ cost: "number" }));
    assert.match(html, /<tr class="ps-table-total"><td>T<\/td><td class="ps-number">0.3<\/td>/);
  });
});

suite("errors", () => {
  test("a data set or a column that does not exist names the block's field, not the name", () => {
    fails(
      () =>
        renderBlock(
          { type: "table", data: "constructor" },
          { locale: resolveLocale(), data: (n) => new Map<string, Table>().get(n) },
        ),
      "block-data-missing",
      "/data",
    );
    const cases: [Omit<TableBlock, "type" | "data">, string][] = [
      [{ columns: [{ column: "service" }, { column: "secret name" }] }, "/columns/1/column"],
      [{ sort: [{ column: "__proto__" }] }, "/sort/0/column"],
      [{ total: { label: "T", columns: ["toString"] } }, "/total/columns/0"],
    ];
    for (const [block, path] of cases) {
      assert.throws(
        () => render(block),
        (error: Error) => {
          assert.doesNotMatch(error.message, /secret|proto|toString/);
          return true;
        },
      );
      fails(() => render(block), "block-column-missing", path);
    }
  });

  test("a value no format can show, from code that built the table, names its column", () => {
    const table: Table = { columns: ["n", "d"], rows: [[NaN, { kind: "date", ms: 0 }]] };
    fails(() => render({ columns: [{ column: "n" }] }, table), "block-value", "/columns/0/number");
    const infinite: Table = { columns: ["n"], rows: [[Infinity]] };
    const total = { label: "T", columns: ["n"] };
    fails(() => render({ total }, infinite), "block-value", "/total/columns/0");
    const dates: Table = { columns: ["d"], rows: [[{ kind: "date", ms: NaN }]] };
    fails(() => render({}, dates), "block-value", "/columns/0/date");
  });

  test("a format the renderer cannot use names its column", () => {
    fails(
      () =>
        render({ columns: [{ column: "cost", number: { style: "currency", currency: "QQQ" } }] }),
      "block-format",
      "/columns/0/number",
    );
  });
});

suite("long tables", () => {
  const long = (count: number): Table => ({
    columns: ["n"],
    rows: Array.from({ length: count }, (_, i) => [i]),
  });

  test("print in chunks of the same header, the total after the last row", () => {
    const html = render(
      { total: { label: "Total", columns: ["n"] } },
      long(2 * TABLE_CHUNK_ROWS + 2),
    );
    assert.equal(html.match(/<table>/g)?.length, 3);
    assert.equal(html.match(/<thead>/g)?.length, 3);
    assert.equal(rows(html).length, 2 * TABLE_CHUNK_ROWS + 3);
    // with every column added up, the total row has no room for its label
    const end =
      '<tr class="ps-table-total"><td class="ps-number">2,003,001</td></tr></tbody></table></div>';
    assert.ok(html.endsWith(end));
    assert.equal(render({}, long(0)).match(/<table>/g)?.length, 1);
  });

  test("a last chunk of fewer than three rows, a total among them, goes into the one before", () => {
    const tables = (count: number, total = false) =>
      render(total ? { total: { label: "Total", columns: ["n"] } } : {}, long(count)).match(
        /<table>/g,
      )?.length;
    assert.equal(tables(TABLE_CHUNK_ROWS + 2), 1);
    assert.equal(tables(TABLE_CHUNK_ROWS + 3), 2);
    assert.equal(tables(TABLE_CHUNK_ROWS + 1, true), 1);
    assert.equal(tables(TABLE_CHUNK_ROWS + 2, true), 2);
  });

  test("more rows than a table prints fail, unless the row limit keeps them within", () => {
    const limits = { tableRows: 10 };
    fails(() => render({}, long(11), { limits }), "block-too-large", "");
    fails(() => render({ limit: 20 }, long(11), { limits }), "block-too-large", "/limit");
    assert.equal(rows(render({ limit: 10 }, long(11), { limits })).length, 10);
  });

  test("HTML over the output limit fails while the chunks are made", () => {
    fails(
      () => render({}, long(3 * TABLE_CHUNK_ROWS), { limits: { outputBytes: 50_000 } }),
      "block-too-large",
    );
  });
});
