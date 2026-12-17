// The drawing cost of the print budget: what the SVG blocks of a report cost Chromium to print,
// as the SVG check weighs each (svg/cost.ts), summed over the report.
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

/** Renders `blocks` within a drawing cost of `limit`, then fails them with one unit less. */
async function edge(blocks: Block[], limit: number, path: string): Promise<void> {
  await renderDocument(report(...blocks), context, { budget: { drawingCost: limit } });
  await assert.rejects(
    renderDocument(report(...blocks), context, { budget: { drawingCost: limit - 1 } }),
    (error: unknown) => {
      assert.ok(error instanceof ReportTooLargeError, String(error));
      const { setting, limit: over, counted } = error;
      assert.deepEqual(
        { setting, over, counted, path: error.path },
        {
          setting: "drawingCost",
          over: limit - 1,
          counted: limit,
          path,
        },
      );
      return true;
    },
  );
}

suite("drawing cost", () => {
  /** A drawing of `shapes` plain rects, which costs one unit each and one for its root. */
  const drawing = (shapes: number, filter = ""): Block => ({
    type: "svg",
    alt: "Plan",
    content:
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${filter}` +
      '<rect width="1" height="1"/>'.repeat(shapes) +
      "</svg>",
  });

  test("one expensive drawing over the budget fails the report at its block", async () => {
    // 40 rects, each with a filter of two primitives: the rect, the filter's three elements and
    // two filter applications; then the root, the style and the filter's elements once more
    const shadow =
      '<filter id="f"><feOffset dx="1"/><feGaussianBlur stdDeviation="1"/></filter>' +
      "<style>rect { filter: url(#f) }</style>";
    const cost = 40 * (1 + 3 + 2 * 10) + 1 + 1 + 3;
    const block = drawing(40, shadow);
    await edge([block], cost, "/sections/1/blocks/0");
  });

  test("the costs of several drawings add up over the report", async () => {
    const blocks = [drawing(99), drawing(99), drawing(99)];
    await edge(blocks, 300, "/sections/1/blocks/2");
  });

  test("a drawing in a column counts too", async () => {
    const columns = {
      type: "columns",
      columns: [{ blocks: [drawing(99)] }, { blocks: [drawing(99)] }],
    } as Block;
    await edge([drawing(99), columns], 300, "/sections/1/blocks/1/columns/1/blocks/0");
  });
});
