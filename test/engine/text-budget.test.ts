// The text elements of the print budget: what the text blocks of a report cost Chromium to lay
// out, counted as the elements of each block's HTML and summed over the report.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  renderDocument,
  ReportTooLargeError,
  resolveLocale,
  type Block,
} from "../../src/engine/index.ts";

const context = { locale: resolveLocale({ tag: "en-GB" }), data: () => undefined };

const report = (...blocks: Block[]) => ({
  report: { schemaVersion: 1 as const, sections: [{ blocks: [] }, { blocks }] },
});

/** Renders `blocks` within `limit` text elements, then fails them with one element less. */
async function edge(blocks: Block[], limit: number, path: string): Promise<void> {
  await renderDocument(report(...blocks), context, { budget: { totalTextElements: limit } });
  await assert.rejects(
    renderDocument(report(...blocks), context, { budget: { totalTextElements: limit - 1 } }),
    (error: unknown) => {
      assert.ok(error instanceof ReportTooLargeError, String(error));
      const { setting, limit: over, counted } = error;
      assert.deepEqual(
        { setting, over, counted, path: error.path },
        { setting: "totalTextElements", over: limit - 1, counted: limit, path },
      );
      return true;
    },
  );
}

suite("text elements", () => {
  test("one block's elements count, inline ones included", async () => {
    // three paragraphs, one with a strong and a link
    const block: Block = {
      type: "text",
      format: "markdown",
      content: "One\n\nTwo **bold** and [a link](https://example.com)\n\nThree",
    };
    await edge([block], 5, "/sections/1/blocks/0");
  });

  test("the elements of all text blocks add up, and the block over is named", async () => {
    const html = (items: number): Block => ({
      type: "text",
      format: "html",
      content: `<ul>${"<li>item</li>".repeat(items)}</ul>`,
    });
    // a list of 3 items is 4 elements, one of 5 items 6
    await edge([html(3), html(5)], 10, "/sections/1/blocks/1");
  });

  test("the rows and cells of a table count as printed cells, not as text elements", async () => {
    // a table of 3 rows of 2 cells, one with a bold word: the table, its body and the strong
    const block: Block = {
      type: "text",
      format: "html",
      content: `<table>${"<tr><td>a</td><td>b</td></tr>".repeat(2)}<tr><td><b>c</b></td><td>d</td></tr></table>`,
    };
    await edge([block], 3, "/sections/1/blocks/0");
  });

  test("a table row without cells counts as a text element", async () => {
    // the table, its body and 1,000 empty rows, which hold no cell to count
    const block: Block = {
      type: "text",
      format: "html",
      content: `<table>${"<tr></tr>".repeat(1000)}</table>`,
    };
    await edge([block], 1002, "/sections/1/blocks/0");
  });

  test("a column element counts once for each column it spans", async () => {
    // the table, its body, 3 + 1 columns, and 1,000 for a span over the most HTML allows
    const block: Block = {
      type: "text",
      format: "html",
      content: `<table><col span="3"><col><colgroup span="5000"></colgroup><tr><td>a</td></tr></table>`,
    };
    // the parser puts a column group of its own around the first two
    await edge([block], 1007, "/sections/1/blocks/0");
  });
});
