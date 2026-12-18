// Where a table breaks across pages, printed through the engine. A table starts with its heading,
// its header and at least three rows on a page. It ends with at least three, its total among them.
// A report is printed with ever more lines of text before the table, so the table's start and its
// end each pass the foot of a page once.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createChromiumEngine, renderPdf, type RenderRequest } from "../../../src/engine/index.ts";

const engine = createChromiumEngine({});
after(() => engine.close());

const ROWS = 20;
const rows = Array.from({ length: ROWS }, (_, i) => ({
  name: `row${String(i + 1).padStart(2, "0")}`,
  n: i,
}));

/** A report of `lines` lines of text, then a heading and a table of ROWS rows with a total. */
const request = (lines: number): RenderRequest => ({
  schemaVersion: 1,
  data: [{ name: "t", format: "json", content: JSON.stringify(rows) }],
  report: {
    schemaVersion: 1,
    sections: [
      {
        blocks: [
          {
            type: "text",
            format: "markdown",
            content: Array.from({ length: lines }, (_, i) => `Line ${String(i)}`).join("\n\n"),
          },
          { type: "heading", text: "Tickets", level: 3 },
          {
            type: "table",
            data: "t",
            columns: [{ column: "name", label: "Name" }, { column: "n" }],
            total: { label: "Total", columns: ["n"] },
          },
        ],
      },
    ],
  },
});

/** The page each of these texts first shows on: the heading, every row's name, the total. */
async function pagesOf(pdf: Uint8Array): Promise<Map<string, number>> {
  const document = await getDocument({ data: pdf.slice(), useSystemFonts: false }).promise;
  const pages = new Map<string, number>();
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    for (const item of (await page.getTextContent()).items) {
      if (!("str" in item) || !/^(row\d\d|Tickets|Total)$/.test(item.str)) continue;
      if (!pages.has(item.str)) pages.set(item.str, number);
    }
  }
  return pages;
}

test("a table keeps three rows with its heading and two with its total at a page break", async () => {
  const breaks = { start: 0, end: 0 };
  // from a table that fits below the text on its page to one whose start passes the foot of it
  for (let lines = 40; lines <= 62; lines++) {
    const pages = await pagesOf(await renderPdf(request(lines), { engine }));
    const on = (page: number | undefined) => rows.filter((row) => pages.get(row.name) === page);
    const heading = pages.get("Tickets");
    const total = pages.get("Total");
    if (heading === total) continue;
    // the table breaks: at least three rows with its heading, at least two with its total
    assert.ok(
      on(heading).length >= 3,
      `${String(lines)} lines: ${String(on(heading).length)} rows`,
    );
    assert.ok(on(total).length >= 2, `${String(lines)} lines: ${String(on(total).length)} rows`);
    if (on(heading).length < 6) breaks.start += 1;
    if (on(total).length < 6) breaks.end += 1;
  }
  // the text moved each end of the table past the foot of a page
  assert.ok(breaks.start > 0 && breaks.end > 0, JSON.stringify(breaks));
});
