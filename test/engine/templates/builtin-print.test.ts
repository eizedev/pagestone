// The examples of the built-in templates printed by the real engine: each prints on the pages it
// was designed for, in the page's orientation, and only in the bundled fonts, the header and the
// page numbers too, which a margin box would otherwise set in a font of the machine. Each page
// shows the report's title at the top and its number of all pages at the foot, except where the
// templates leave them out: no header on the first page, neither on a cover.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { renderPdf, type ChromiumEngine } from "../../../src/engine/index.ts";
import type { RenderRequest } from "../../../src/engine/schema/types.ts";
import { examples } from "./examples.ts";
import { lettersOf, marginsOf, type Margins } from "./margins.ts";
import { testEngine } from "../pdf/trap.ts";

let engine: ChromiumEngine;
before(() => {
  engine = testEngine();
});
after(async () => {
  await engine.close();
});

/**
 * The pages of a PDF, the size of its first in points, and its fonts without subset prefix. A
 * Type 3 font has no name: Chromium writes one when it draws glyphs itself, such as a bold it
 * thickens from a regular face (#29), so it counts as a font of its own.
 */
async function facts(pdf: Uint8Array) {
  const document = await PDFDocument.load(pdf);
  const fonts = new Set<string>();
  for (const [, object] of document.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    const name = object.get(PDFName.of("BaseFont"));
    if (name instanceof PDFName) fonts.add(name.decodeText().replace(/^[A-Z]{6}\+/, ""));
    if (object.get(PDFName.of("Subtype")) === PDFName.of("Type3")) fonts.add("Type 3");
  }
  const { width, height } = document.getPage(0).getSize();
  return { pages: document.getPageCount(), landscape: width > height, fonts };
}

/** The pages each example takes: a cover, a page break or a section that starts a page. */
const PAGES: Readonly<Record<string, number>> = {
  showcase: 2,
  report: 1,
  "report-landscape": 1,
  "wide-tables": 1,
  sla: 3,
  invoice: 1,
  documentation: 2,
};

/** The longest title the header prints whole, ellipsis included (`truncate` in builtin/document.liquid). */
const TITLE_LENGTH = 80;

/** Whether a request starts with a cover, which takes the first page. */
const startsWithCover = (request: RenderRequest) =>
  request.report.sections[0]?.blocks[0]?.type === "cover";

/** What each page of a request should show in its margins, as the templates page describes it. */
function expectedMargins(
  request: RenderRequest,
  pages: number,
): Pick<Margins, "header" | "footer">[] {
  const title = request.report.title ?? "";
  return Array.from({ length: pages }, (_, index) => {
    const cover = index === 0 && startsWithCover(request);
    return {
      header: index === 0 ? "" : lettersOf(title),
      footer: cover ? "" : lettersOf(`${String(index + 1)} / ${String(pages)}`),
    };
  });
}

suite("the examples in print", () => {
  test("each prints on its pages, landscape where its template says, in the bundled fonts", async () => {
    for (const [name, request] of examples()) {
      const pdf = await renderPdf(request, { engine });
      const { pages, landscape, fonts } = await facts(pdf);
      assert.equal(pages, PAGES[name], name);
      assert.equal(landscape, name === "report-landscape", name);
      // only the SLA example prints a symbol (`≥`), so only it may use the symbol font
      const bundled =
        name === "sla" ? /^(Inter-|JetBrainsMono-|DejaVuSans(-|$))/ : /^(Inter|JetBrainsMono)-/;
      for (const font of fonts) assert.match(font, bundled, `${name}: ${font}`);
      const margins = (await marginsOf(pdf)).map(({ header, footer }) => ({ header, footer }));
      assert.deepEqual(margins, expectedMargins(request, pages), name);
    }
  });

  test("a long title is cut short in the header and stays inside the page", async () => {
    const request = examples().get("documentation");
    assert.ok(request !== undefined && startsWithCover(request));
    const title = "Quarterly operations handbook ".repeat(6).trim();
    const pdf = await renderPdf({ ...request, report: { ...request.report, title } }, { engine });
    const [, ...rest] = await marginsOf(pdf);
    assert.ok(rest.length > 0);
    for (const page of rest) {
      assert.equal(page.header, lettersOf(`${title.slice(0, TITLE_LENGTH - 1)}…`));
      assert.ok(page.headerEnd <= page.width, `${String(page.headerEnd)} > ${String(page.width)}`);
    }
  });
});

suite("code in print", () => {
  test("bold code prints in the bold face of the monospace font, not a thickened regular one", async () => {
    const markdown = [
      "Plain `code` and **`bold code`** in a line.",
      "## A heading with `code`",
      "| `setting` | Value |\n| --- | --- |\n| `port` | **`8080`** |",
      "```\nnpm start\n```",
    ].join("\n\n");
    const request: RenderRequest = {
      schemaVersion: 1,
      report: {
        schemaVersion: 1,
        sections: [
          {
            blocks: [
              { type: "text", format: "markdown", content: markdown },
              { type: "text", format: "html", content: "<pre><code><b>npm</b> start</code></pre>" },
            ],
          },
        ],
      },
    };
    const { fonts } = await facts(await renderPdf(request, { engine }));
    assert.deepEqual([...fonts].sort(), [
      "Inter-Bold",
      "Inter-Regular",
      "JetBrainsMono-Bold",
      "JetBrainsMono-Regular",
    ]);
  });
});

suite("symbols in print", () => {
  test("arrows, check marks, shapes and maths print in the bundled symbol font", async () => {
    // what reports use; the symbol font lacks only a few, such as ⓘ, ⌚ and ⏱, left out here
    const symbols = "← → ↑ ↓ ⇒ ✓ ✔ ✗ ☐ ☑ • ◦ ▪ ▸ ● ○ ■ □ ▲ ▼ ◆ ★ ⚠ ≤ ≥ ≠ ≈ ∞ √ ∑ ‰ ‡ №";
    const request: RenderRequest = {
      schemaVersion: 1,
      report: {
        schemaVersion: 1,
        sections: [
          {
            blocks: [{ type: "text", format: "markdown", content: `${symbols}\n\n**${symbols}**` }],
          },
        ],
      },
    };
    const { fonts } = await facts(await renderPdf(request, { engine }));
    assert.deepEqual([...fonts].sort(), [
      "DejaVuSans",
      "DejaVuSans-Bold",
      "Inter-Bold",
      "Inter-Regular",
    ]);
  });
});
