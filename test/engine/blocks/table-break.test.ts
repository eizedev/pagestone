// Where a table breaks across pages, printed through the engine. A table starts with its heading,
// its header and at least three rows on a page. It ends with at least three, its total among them.
// Each chunk of a long table starts with at least three rows under its repeated header.
// A report is printed with ever more lines of text before the table, so the table's start and its
// end each pass the foot of a page once.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { TABLE_CHUNK_ROWS } from "../../../src/engine/blocks/table/print.ts";
import { renderPdf, type RenderRequest } from "../../../src/engine/index.ts";
import { testEngine } from "../pdf/trap.ts";

const engine = testEngine({});
after(() => engine.close());

const ROWS = 20;

/** `count` rows named row0001 and on, so that no name starts another. */
const rowsOf = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ name: `row${String(i + 1).padStart(4, "0")}`, n: i }));

const rows = rowsOf(ROWS);

/** A report of `lines` lines of text, then a heading and a table of `table` with a total. */
const request = (lines: number, table = rows): RenderRequest => ({
  schemaVersion: 1,
  data: [{ name: "t", format: "json", content: JSON.stringify(table) }],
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

/**
 * The lines of each page from top to bottom. The runs of a line are joined without spaces, since
 * Chromium on Linux splits words into runs of their own (margins.ts).
 */
async function linesOf(pdf: Uint8Array): Promise<string[][]> {
  const document = await getDocument({ data: pdf.slice(), useSystemFonts: false }).promise;
  const pages: string[][] = [];
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    const lines = new Map<number, { x: number; text: string }[]>();
    for (const item of (await page.getTextContent()).items) {
      if (!("str" in item)) continue;
      const y = Math.round(item.transform[5] as number);
      lines.set(y, [...(lines.get(y) ?? []), { x: item.transform[4] as number, text: item.str }]);
    }
    // PDF coordinates grow upwards: the highest line is the first
    pages.push(
      [...lines.entries()]
        .sort(([a], [b]) => b - a)
        .map(([, runs]) =>
          runs
            .sort((a, b) => a.x - b.x)
            .map(({ text }) => text)
            .join("")
            .replace(/\s+/gu, ""),
        ),
    );
  }
  return pages;
}

/** The page each label first shows on, counted from 1, by the start of a line. */
function pagesOf(pages: string[][], labels: string[]): Map<string, number> {
  const found = new Map<string, number>();
  pages.forEach((lines, index) => {
    for (const line of lines) {
      const label = labels.find((each) => line.startsWith(each));
      if (label !== undefined && !found.has(label)) found.set(label, index + 1);
    }
  });
  return found;
}

test("a table keeps three rows with its heading and two with its total at a page break", async () => {
  const breaks = { start: 0, end: 0 };
  // from a table that fits below the text on its page to one whose start passes the foot of it
  for (let lines = 40; lines <= 62; lines++) {
    const labels = [...rows.map((row) => row.name), "Tickets", "Total"];
    const pages = pagesOf(await linesOf(await renderPdf(request(lines), { engine })), labels);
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

test("a chunk of a long table starts with three rows under its repeated header", async () => {
  const long = rowsOf(TABLE_CHUNK_ROWS + 10);
  const [last, first, second, third] = long.slice(TABLE_CHUNK_ROWS - 1).map((row) => row.name);
  const starts = { onNewPage: 0, midPage: 0 };
  // line by line, the text moves the end of the first chunk across the foot of a page; without the
  // rule for every chunk, at 17 lines the repeated header and one row stood at the foot of a page
  for (let lines = 10; lines <= 24; lines++) {
    const pages = await linesOf(await renderPdf(request(lines, long), { engine }));
    const on = pagesOf(pages, [last ?? "", first ?? "", second ?? "", third ?? ""]);
    const start = on.get(first ?? "");
    assert.ok(start !== undefined, `${String(lines)} lines: the second chunk is missing`);
    // its first three rows on one page
    assert.equal(on.get(second ?? ""), start, `${String(lines)} lines`);
    assert.equal(on.get(third ?? ""), start, `${String(lines)} lines`);
    // a header is followed by a row on its page; the page number may come after both
    for (const [index, page] of pages.entries()) {
      const header = page.findLastIndex((line) => line.startsWith("Name"));
      const row = page.findLastIndex((line) => /^row\d{4}/u.test(line));
      assert.ok(
        header < row,
        `${String(lines)} lines: a header alone on page ${String(index + 1)}`,
      );
    }
    if (on.get(last ?? "") === start) starts.midPage += 1;
    else starts.onNewPage += 1;
  }
  // the second chunk started both in the middle of a page and on a new one, so its start passed
  // the foot of a page
  assert.ok(starts.midPage > 0 && starts.onNewPage > 0, JSON.stringify(starts));
});
