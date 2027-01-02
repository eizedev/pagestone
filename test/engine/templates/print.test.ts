// The built-in template printed by the real engine: the page has the size of the design tokens,
// the text prints in the bundled fonts, and a diagram block is drawn, with its labels in the body
// font too. The
// layout blocks break the pages where they say.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import {
  renderDiagramBlock,
  type Block,
  type ChromiumEngine,
  type Table,
} from "../../../src/engine/index.ts";
import { resolveLocale } from "../../../src/engine/locale/resolve.ts";
import { renderDocument } from "../../../src/engine/templates/document.ts";
import type { DiagramBlock, Report, TokenDocument } from "../../../src/engine/schema/types.ts";
import { testEngine } from "../pdf/trap.ts";
import { wearing } from "../operator-design.ts";

const CONTEXT = { locale: resolveLocale({ tag: "en-GB" }), data: () => undefined };

/** A report of one text block in Markdown. */
const report = (content: string, title?: string): Report => ({
  schemaVersion: 1,
  ...(title === undefined ? {} : { title }),
  sections: [{ blocks: [{ type: "text", format: "markdown", content }] }],
});

let engine: ChromiumEngine;
before(() => {
  engine = testEngine();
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

  test("the page size of the template's design", async () => {
    const length = (value: number) =>
      ({ $type: "dimension", $value: { value, unit: "mm" } }) as const;
    const tokens: TokenDocument = {
      schemaVersion: 1,
      tokens: { page: { width: length(100), height: length(150) } },
    };
    const html = await renderDocument({ report: report("x") }, CONTEXT, wearing(tokens));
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

suite("a diagram block in print", () => {
  test("a report's diagram block, also in a column, is drawn and printed as an image", async () => {
    const diagram: DiagramBlock = {
      type: "diagram",
      format: "mermaid",
      content: "flowchart LR\n  accTitle: Order flow\n  Order --> Invoice",
    };
    const inColumn: Report = {
      schemaVersion: 1,
      sections: [{ blocks: [{ type: "columns", columns: [{ blocks: [diagram] }] }] }],
    };
    const html = await renderDocument({ report: inColumn }, CONTEXT, { mermaid: engine });
    assert.match(html, /<img src="data:image\/svg\+xml;base64,[^"]+" alt="Order flow">/);
    assert.equal((await PDFDocument.load(await engine.print(html))).getPageCount(), 1);
  });
});

suite("the layout blocks in print", () => {
  const services: Table = {
    columns: ["service", "uptime"],
    rows: Array.from({ length: 300 }, (_, i) => [`Service ${String(i)}`, 99 + i / 1000]),
  };
  const context = { ...CONTEXT, data: () => services };
  const pages = async (blocks: Block[], title?: string) => {
    const report: Report = {
      schemaVersion: 1,
      ...(title === undefined ? {} : { title }),
      sections: [{ ...(title === undefined ? {} : { title: "Section" }), blocks }],
    };
    const pdf = await PDFDocument.load(
      await engine.print(await renderDocument({ report }, context)),
    );
    return pdf.getPageCount();
  };
  const heading: Block = { type: "heading", text: "Next" };

  test("a cover is the first page, in place of the titles before it, and the next block starts a page", async () => {
    const cover: Block = {
      type: "cover",
      title: "Service report",
      details: [{ label: "Date", value: "2026-12-31", date: {} }],
    };
    assert.equal(await pages([cover, heading], "Report"), 2);
    assert.equal(await pages([cover, heading]), 2);
    // a cover after other blocks starts a page of its own too
    assert.equal(await pages([heading, cover, heading]), 3);
    // a cover longer than a page goes on over the next one; no detail is cut off
    const details = Array.from({ length: 60 }, (_, i) => ({
      label: `Item ${String(i)}`,
      value: "x",
    }));
    assert.equal(await pages([{ ...cover, details }, heading]), 3);
  });

  test("a page break ends the page", async () => {
    assert.equal(
      await pages([heading, { type: "pagebreak" }, heading, { type: "pagebreak" }, heading]),
      3,
    );
  });

  test("a column longer than a page goes on over the next pages", async () => {
    const table: Block = { type: "table", data: "services" };
    const alone = await pages([table]);
    assert.ok(alone > 3, String(alone));
    const side: Block = {
      type: "columns",
      columns: [{ blocks: [table] }, { blocks: [heading] }],
    };
    // a column cut off at the end of the first page would print one page
    assert.equal(await pages([side]), alone);
  });
});
