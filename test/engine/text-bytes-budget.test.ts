// The text bytes of the print budget: the sanitised HTML of all text blocks, summed over the report,
// since Chromium's memory to lay out long text grows with its bytes even where it has few elements.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  renderDocument,
  renderTextBlock,
  ReportTooLargeError,
  resolveLocale,
  type Block,
  type TextBlock,
} from "../../src/engine/index.ts";

const context = { locale: resolveLocale({ tag: "en-GB" }), data: () => undefined };

const report = (...blocks: Block[]) => ({
  report: { schemaVersion: 1 as const, sections: [{ blocks: [] }, { blocks }] },
});

test("the HTML of all text blocks counts, up to the block over it", async () => {
  // one long paragraph each: few elements, many bytes
  const long = (words: number): TextBlock => ({
    type: "text",
    format: "markdown",
    content: "word ".repeat(words).trim(),
  });
  const blocks = [long(100), long(300)];
  const total = blocks.reduce((sum, block) => sum + Buffer.byteLength(renderTextBlock(block)), 0);
  await renderDocument(report(...blocks), context, { budget: { totalTextBytes: total } });
  await assert.rejects(
    renderDocument(report(...blocks), context, { budget: { totalTextBytes: total - 1 } }),
    (error: unknown) => {
      assert.ok(error instanceof ReportTooLargeError, String(error));
      const { setting, limit, counted, path } = error;
      assert.deepEqual(
        { setting, limit, counted, path },
        {
          setting: "totalTextBytes",
          limit: total - 1,
          counted: total,
          path: "/sections/1/blocks/1",
        },
      );
      return true;
    },
  );
});

test("the bytes are those of the sanitised HTML, not of the source", async () => {
  // the sanitiser removes the script, so only the paragraph is laid out and counted
  const block: TextBlock = { type: "text", format: "html", content: "<p>a</p><script>x</script>" };
  const bytes = Buffer.byteLength(renderTextBlock(block));
  assert.ok(bytes < Buffer.byteLength(block.content));
  await renderDocument(report(block), context, { budget: { totalTextBytes: bytes } });
});

test("bytes count, not characters", async () => {
  // each "ä" is one character and two bytes in UTF-8
  const block: TextBlock = { type: "text", format: "markdown", content: "ä".repeat(100) };
  const bytes = Buffer.byteLength(renderTextBlock(block));
  assert.ok(bytes > renderTextBlock(block).length);
  await renderDocument(report(block), context, { budget: { totalTextBytes: bytes } });
  await assert.rejects(
    renderDocument(report(block), context, { budget: { totalTextBytes: bytes - 1 } }),
    (error: unknown) => error instanceof ReportTooLargeError && error.counted === bytes,
  );
});
