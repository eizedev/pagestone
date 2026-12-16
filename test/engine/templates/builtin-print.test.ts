// The examples of the built-in templates printed by the real engine: each prints on the pages it
// was designed for, in the page's orientation, and only in the bundled fonts, the header and the
// page numbers too, which a margin box would otherwise set in a font of the machine.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { createChromiumEngine, renderPdf, type ChromiumEngine } from "../../../src/engine/index.ts";
import { examples } from "./examples.ts";

let engine: ChromiumEngine;
before(() => {
  engine = createChromiumEngine();
});
after(async () => {
  await engine.close();
});

/** The pages of a PDF, the size of its first in points, and its fonts without subset prefix. */
async function facts(pdf: Uint8Array) {
  const document = await PDFDocument.load(pdf);
  const fonts = new Set<string>();
  for (const [, object] of document.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    const name = object.get(PDFName.of("BaseFont"));
    if (name instanceof PDFName) fonts.add(name.decodeText().replace(/^[A-Z]{6}\+/, ""));
  }
  const { width, height } = document.getPage(0).getSize();
  return { pages: document.getPageCount(), landscape: width > height, fonts };
}

/** The pages each example takes: a cover, a page break or a section that starts a page. */
const PAGES: Readonly<Record<string, number>> = {
  report: 1,
  "report-landscape": 1,
  sla: 2,
  invoice: 1,
  documentation: 4,
};

suite("the examples in print", () => {
  test("each prints on its pages, landscape where its template says, in the bundled fonts", async () => {
    for (const [name, request] of examples()) {
      const { pages, landscape, fonts } = await facts(await renderPdf(request, { engine }));
      assert.equal(pages, PAGES[name], name);
      assert.equal(landscape, name === "report-landscape", name);
      for (const font of fonts) assert.match(font, /^(Inter|JetBrainsMono)-/, `${name}: ${font}`);
    }
  });
});
