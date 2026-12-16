// The built-in template printed by the real engine: the page has the size of the design tokens,
// the text prints in the bundled fonts, and a diagram's labels print in the body font too.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import {
  createChromiumEngine,
  renderDiagramBlock,
  type ChromiumEngine,
} from "../../../src/engine/index.ts";
import { resolveLocale } from "../../../src/engine/locale/resolve.ts";
import { renderDocument } from "../../../src/engine/templates/document.ts";
import type { Report, TokenDocument } from "../../../src/engine/schema/types.ts";

const CONTEXT = { locale: resolveLocale({ tag: "en-GB" }), data: () => undefined };

/** A report of one text block in Markdown. */
const report = (content: string, title?: string): Report => ({
  schemaVersion: 1,
  ...(title === undefined ? {} : { title }),
  sections: [{ blocks: [{ type: "text", format: "markdown", content }] }],
});

let engine: ChromiumEngine;
before(() => {
  engine = createChromiumEngine();
});
after(async () => {
  await engine.close();
});

/** The PDF's pages in points, and the names of its fonts without their subset prefix. */
async function facts(pdf: Uint8Array): Promise<{ size: number[]; fonts: Set<string> }> {
  const document = await PDFDocument.load(pdf);
  const fonts = new Set<string>();
  for (const [, object] of document.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    const name = object.get(PDFName.of("BaseFont"));
    if (name instanceof PDFName) fonts.add(name.decodeText().replace(/^[A-Z]{6}\+/, ""));
  }
  const { width, height } = document.getPage(0).getSize();
  return { size: [Math.round(width), Math.round(height)], fonts };
}

const mm = (value: number) => Math.round((value / 25.4) * 72);

suite("the built-in template in print", () => {
  test("A4 from the default design, body text in Inter and code in JetBrains Mono", async () => {
    const html = await renderDocument(
      { report: report("Text with **bold** and `code`.", "Report") },
      CONTEXT,
    );
    const { size, fonts } = await facts(await engine.print(html));
    assert.deepEqual(size, [mm(210), mm(297)]);
    for (const font of ["Inter-Regular", "Inter-Bold", "JetBrainsMono-Regular"]) {
      assert.ok(
        [...fonts].some((name) => name.startsWith(font)),
        `${font} in ${[...fonts].join(", ")}`,
      );
    }
  });

  test("the page size of the request's design", async () => {
    const length = (value: number) =>
      ({ $type: "dimension", $value: { value, unit: "mm" } }) as const;
    const tokens: TokenDocument = {
      schemaVersion: 1,
      tokens: { page: { width: length(100), height: length(150) } },
    };
    const html = await renderDocument({ report: report("x"), tokens }, CONTEXT);
    assert.deepEqual((await facts(await engine.print(html))).size, [mm(100), mm(150)]);
  });

  test("a diagram's labels print in the body font", async () => {
    const diagram = await renderDiagramBlock(engine, {
      type: "diagram",
      format: "mermaid",
      content: "flowchart LR\n  A[Start] --> B[End]",
    });
    // the diagram is the only text on the page, which names no font of its own
    const html = `<!doctype html><html lang="en"><body>${diagram}</body></html>`;
    const { fonts } = await facts(await engine.print(html));
    assert.ok(
      [...fonts].some((name) => name.startsWith("Inter")),
      [...fonts].join(", "),
    );
  });
});
