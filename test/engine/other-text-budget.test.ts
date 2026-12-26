// The text of the print budget outside text blocks: what the cells, headings and other blocks of a
// report print, summed over the report, since a cell counts once however long its text is.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  checkRender,
  jsonReader,
  PRINT_BUDGET,
  renderDocument,
  ReportTooLargeError,
  resolveLocale,
  type Block,
  type ContentBlock,
} from "../../src/engine/index.ts";

const table = jsonReader.read(JSON.stringify([{ a: "ä & b", n: 1234.5 }]));
const context = { locale: resolveLocale({ tag: "en-GB" }), data: () => table };

const render = (blocks: Block[], limit: number) =>
  renderDocument(
    { report: { schemaVersion: 1, sections: [{ blocks: [] }, { blocks }] } },
    context,
    {
      budget: { totalOtherTextBytes: limit },
    },
  );

const over = (limit: number, counted: number, path: string) => (error: unknown) => {
  assert.ok(error instanceof ReportTooLargeError, String(error));
  assert.deepEqual(
    [error.setting, error.limit, error.counted, error.path],
    ["totalOtherTextBytes", limit, counted, path],
  );
  assert.match(error.message, /bytes of text outside text blocks/);
  return true;
};

const heading = (text: string): ContentBlock => ({ type: "heading", text });

suite("the text outside text blocks", () => {
  // each block with the bytes of the text it prints, "&" as the "&amp;" of the HTML
  const blocks: Record<string, { block: Block; bytes: number }> = {
    heading: { block: heading("ä & b"), bytes: 10 },
    // the header's a and n, then the row
    table: { block: { type: "table", data: "d" }, bytes: 2 + 10 + "1,234.5".length },
    pivot: {
      block: {
        type: "pivot",
        data: "d",
        view: {
          rows: ["a"],
          values: [{ field: "n", agg: "sum", label: "N" }],
          totals: { rowGrand: false, colGrand: false },
        },
      },
      // the row again as its grand total
      bytes: 2 + 10 + "1,234.5".length + "Grand Total1,234.5".length,
    },
    address: { block: { type: "address", lines: ["ab", "cd"] }, bytes: 4 },
  };
  for (const [name, { block, bytes }] of Object.entries(blocks)) {
    test(`of a ${name} counts without its markup`, async () => {
      await render([block], bytes);
      await assert.rejects(
        render([block], bytes - 1),
        over(bytes - 1, bytes, "/sections/1/blocks/0"),
      );
    });
  }

  test("adds up over the report, the blocks in columns once each", async () => {
    const columns: Block = {
      type: "columns",
      columns: [{ blocks: [heading("abc")] }, { blocks: [heading("de"), heading("f")] }],
    };
    await render([heading("gh"), columns], 8);
    await assert.rejects(
      render([heading("gh"), columns], 7),
      over(7, 8, "/sections/1/blocks/1/columns/1/blocks/1"),
    );
  });

  test("does not count that of text blocks, which have their own limit, nor of charts", async () => {
    const chart: Block = {
      type: "chart",
      chart: "bar",
      data: "d",
      category: "a",
      series: [{ column: "n" }],
    };
    await render([{ type: "text", format: "markdown", content: "abc" }, chart], 0);
  });
});

test("one long cell printed again and again is refused, also by a check that prints nothing", async () => {
  const cell = "long ".repeat(200_000);
  const request = {
    schemaVersion: 1 as const,
    report: {
      schemaVersion: 1 as const,
      sections: [
        { blocks: Array.from({ length: 6 }, (): Block => ({ type: "table", data: "d" })) },
      ],
    },
    data: [{ name: "d", format: "csv" as const, content: `a\n${cell}\n` }],
  };
  await assert.rejects(checkRender(request, {}), (error) => {
    assert.ok(error instanceof ReportTooLargeError);
    assert.equal(error.setting, "totalOtherTextBytes");
    assert.equal(error.limit, PRINT_BUDGET.totalOtherTextBytes);
    return true;
  });
});
