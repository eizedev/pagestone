// The image bytes of the print budget: the files of all image blocks, summed over the report, since
// the document carries each of them as text. SVG blocks count their bytes against totalSvgBytes.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  renderDocument,
  ReportTooLargeError,
  resolveLocale,
  type Block,
} from "../../src/engine/index.ts";
import { PNG, pngHeader } from "./blocks/helpers.ts";

const context = { locale: resolveLocale({ tag: "en-GB" }), data: () => undefined };

const report = (...blocks: Block[]) => ({
  report: { schemaVersion: 1 as const, sections: [{ blocks: [] }, { blocks }] },
});

test("the bytes of all pictures count, also in a column, up to the block over them", async () => {
  const picture = (content: string): Block => ({
    type: "image",
    mediaType: "image/png",
    content,
    alt: "",
  });
  const plan =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="1" height="1"/></svg>';
  const drawing: Block = { type: "svg", content: plan, alt: "Plan" };
  const inColumns = { type: "columns", columns: [{ blocks: [] }, { blocks: [picture(PNG)] }] };
  const blocks = [picture(pngHeader(4, 4)), drawing, inColumns as Block];
  // the document carries each picture's file; the drawing between them adds nothing here
  const total = Buffer.from(pngHeader(4, 4), "base64").length + Buffer.from(PNG, "base64").length;
  await renderDocument(report(...blocks), context, { budget: { totalImageBytes: total } });
  await assert.rejects(
    renderDocument(report(...blocks), context, { budget: { totalImageBytes: total - 1 } }),
    (error: unknown) => {
      assert.ok(error instanceof ReportTooLargeError, String(error));
      const { setting, limit, counted, path } = error;
      assert.deepEqual(
        { setting, limit, counted, path },
        {
          setting: "totalImageBytes",
          limit: total - 1,
          counted: total,
          path: "/sections/1/blocks/2/columns/1/blocks/0",
        },
      );
      return true;
    },
  );
});

test("a drawing counts against totalSvgBytes, not against the image bytes", async () => {
  const plan = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle r="4"/></svg>';
  const drawing: Block = { type: "svg", content: plan, alt: "Plan" };
  await renderDocument(report(drawing, drawing), context, { budget: { totalImageBytes: 0 } });
});
