// Sections in print (#446): a report's `newPagePerSection` starts each section on a new page in every
// built-in template, without an empty page after a section that ends one already; without it,
// sections follow each other on a page. The headings in a text block print below a section's title.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { renderPdf, type ChromiumEngine } from "../../../src/engine/index.ts";
import type { Block, RenderRequest, Report } from "../../../src/engine/schema/types.ts";
import { testEngine } from "../pdf/trap.ts";
import { examples } from "./examples.ts";

let engine: ChromiumEngine;
before(() => {
  engine = testEngine();
});
after(async () => {
  await engine.close();
});

interface Run {
  text: string;
  /** The font size the run prints in, in points. */
  size: number;
  /** Where the run starts, as a share of the page's width. */
  x: number;
}

/** The runs of text on each page of a PDF, with their sizes, in page order. */
async function pagesOf(pdf: Uint8Array): Promise<Run[][]> {
  const task = getDocument({ data: pdf.slice(), useSystemFonts: false });
  const document = await task.promise;
  const pages: Run[][] = [];
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    const [, , width = 1] = page.view;
    const content = await page.getTextContent();
    pages.push(
      content.items.flatMap((item) =>
        "str" in item && item.str.trim() !== ""
          ? [
              {
                text: item.str,
                size: Math.hypot(item.transform[2] as number, item.transform[3] as number),
                x: (item.transform[4] as number) / width,
              },
            ]
          : [],
      ),
    );
  }
  await task.destroy();
  return pages;
}

type Section = Report["sections"][number];

const text = (content: string): Block => ({ type: "text", format: "markdown", content });
const pagebreak: Block = { type: "pagebreak" };

/** The example of a template with `newPagePerSection` set, or left out. */
function example(name: string, newPagePerSection?: boolean): RenderRequest {
  const request = examples().get(name);
  assert.ok(request, name);
  return newPagePerSection === undefined
    ? request
    : { ...request, report: { ...request.report, newPagePerSection } };
}

const printedPages = async (request: RenderRequest) =>
  pagesOf(await renderPdf(request, { engine }));

/** Whether a page prints a run that holds `words`. */
const shows = (page: readonly Run[] | undefined, words: string) =>
  (page ?? []).some(({ text: run }) => run.includes(words));

suite("a page per section", () => {
  test("each section starts a page with newPagePerSection, and shares one without it", async () => {
    // documentation: a cover, then three chapters
    const paged = await printedPages(example("documentation", true));
    assert.equal(paged.length, 4);
    for (const [page, title] of [
      [1, "Introduction"],
      [2, "Installation"],
      [3, "Checking"],
    ] as const) {
      assert.ok(shows(paged[page], title), `${title} on page ${String(page + 1)}`);
    }
    const flowing = await printedPages(example("documentation"));
    assert.equal(flowing.length, 2);
    assert.ok(["Introduction", "Installation", "Checking"].every((t) => shows(flowing[1], t)));
  });

  test("every built-in template follows it", async () => {
    // report has two sections on one page; sla a cover and two sections
    assert.equal((await printedPages(example("report", true))).length, 2);
    assert.equal((await printedPages(example("report"))).length, 1);
    const sla = await printedPages(example("sla", true));
    assert.equal(sla.length, 3);
    assert.ok(shows(sla[2], "Services") && !shows(sla[1], "Services"));
    for (const template of ["report-landscape", "invoice", "sla", "documentation"]) {
      const request: RenderRequest = {
        schemaVersion: 1,
        template,
        report: {
          schemaVersion: 1,
          newPagePerSection: true,
          sections: [{ blocks: [text("First.")] }, { blocks: [text("Second.")] }],
        },
      };
      const pages = await printedPages(request);
      assert.equal(pages.length, 2, template);
      assert.ok(shows(pages[1], "Second") && !shows(pages[0], "Second"), template);
    }
  });
});

suite("a page per section after a page of its own", () => {
  test("a section that ends with a page break or a cover leaves no page empty", async () => {
    const request: RenderRequest = {
      schemaVersion: 1,
      report: {
        schemaVersion: 1,
        newPagePerSection: true,
        sections: [
          { title: "One", blocks: [text("First."), { type: "pagebreak" }] },
          { title: "Two", blocks: [text("Second.")] },
          { blocks: [{ type: "cover", title: "Part B" }] },
          { title: "Three", blocks: [text("Third.")] },
        ],
      },
    };
    const pages = await printedPages(request);
    assert.deepEqual(
      pages.map((page) => ["One", "Two", "Part", "Three"].find((title) => shows(page, title))),
      ["One", "Two", "Part", "Three"],
    );
  });
});

suite("a page break after a table that fills its page", () => {
  const table: Block = { type: "table", data: "t" };
  const next = text("Next.");
  // the lengths around a full page: with one of them, the table ends right at the foot of the page
  const lengths = [33, 34, 35, 36, 37];
  const first: Section = { title: "First", blocks: [text("First."), pagebreak] };
  const breaks: Record<string, Pick<Report, "sections" | "newPagePerSection">> = {
    "of newPagePerSection": {
      newPagePerSection: true,
      sections: [first, { title: "Table", blocks: [table] }, { title: "Next", blocks: [next] }],
    },
    "at the end of a section": {
      sections: [
        first,
        { title: "Table", blocks: [table, pagebreak] },
        { title: "Next", blocks: [next] },
      ],
    },
    "at the start of a section": {
      sections: [first, { title: "Table", blocks: [table] }, { blocks: [pagebreak, next] }],
    },
  };
  for (const [place, report] of Object.entries(breaks)) {
    test(`${place} leaves no page empty`, async () => {
      for (const length of lengths) {
        const rows = Array.from({ length }, (_, i) => ({ item: `Row ${String(i + 1)}` }));
        const pages = await printedPages({
          schemaVersion: 1,
          report: { schemaVersion: 1, ...report },
          data: [{ name: "t", format: "json", content: JSON.stringify(rows) }],
        });
        // the last row's page, then the next block's
        const [last, after] = pages.slice(-2);
        assert.ok(shows(last, `Row ${String(length)}`), `${String(length)} rows`);
        assert.ok(shows(after, "Next."), `${String(length)} rows`);
      }
    });
  }
});

suite("two page breaks in a row", () => {
  test("leave one page empty", async () => {
    const request: RenderRequest = {
      schemaVersion: 1,
      report: {
        schemaVersion: 1,
        sections: [{ blocks: [text("First."), pagebreak, pagebreak, text("Next.")] }],
      },
    };
    const pages = await printedPages(request);
    assert.deepEqual(
      pages.map((page) => ["First.", "Next."].find((words) => shows(page, words))),
      ["First.", undefined, "Next."],
    );
  });
});

suite("a page of its own without newPagePerSection", () => {
  test("a cover in a later section leaves no page empty after it", async () => {
    const request: RenderRequest = {
      schemaVersion: 1,
      report: {
        schemaVersion: 1,
        sections: [
          { title: "One", blocks: [text("First.")] },
          { blocks: [{ type: "cover", title: "Part B" }] },
          { title: "Two", blocks: [text("Second.")] },
        ],
      },
    };
    const pages = await printedPages(request);
    assert.deepEqual(
      pages.map((page) => ["One", "Part", "Two"].find((title) => shows(page, title))),
      ["One", "Part", "Two"],
    );
  });

  test("a section that prints nothing ends no page", async () => {
    const request: RenderRequest = {
      schemaVersion: 1,
      report: {
        schemaVersion: 1,
        newPagePerSection: true,
        sections: [
          { blocks: [] },
          { title: "One", blocks: [text("First.")] },
          { title: "Two", blocks: [text("Second.")] },
          { blocks: [] },
        ],
      },
    };
    assert.equal((await printedPages(request)).length, 2);
  });
});

suite("tables in a text block", () => {
  test("keep the alignment of their columns", async () => {
    const table = "| Name | Count |\n| --- | ---: |\n| alpha | 7 |";
    const request: RenderRequest = {
      schemaVersion: 1,
      report: { schemaVersion: 1, sections: [{ blocks: [text(table)] }] },
    };
    const [page = []] = await printedPages(request);
    const at = (words: string) => page.find(({ text: run }) => run.includes(words))?.x ?? 0;
    // the second column takes the right half of the page's content; aligned right, it ends there
    assert.ok(at("7") > 0.8, `7 at ${String(at("7"))}`);
    assert.ok(at("Count") > 0.75, `Count at ${String(at("Count"))}`);
    assert.ok(at("alpha") < 0.2);
  });
});

suite("headings in a text block", () => {
  test("print below the section's title, the first two levels larger than the rest", async () => {
    const request: RenderRequest = {
      schemaVersion: 1,
      report: {
        schemaVersion: 1,
        sections: [
          {
            title: "Chapter",
            blocks: [text("# Alpha\n\n## Bravo\n\n### Charlie\n\n#### Delta\n\nBody text.")],
          },
        ],
      },
    };
    const [page = []] = await printedPages(request);
    const size = (words: string) => page.find(({ text: run }) => run.includes(words))?.size ?? 0;
    const [chapter, alpha, bravo, charlie, delta, body] = [
      "Chapter",
      "Alpha",
      "Bravo",
      "Charlie",
      "Delta",
      "Body",
    ].map(size) as [number, number, number, number, number, number];
    assert.ok(alpha > 0 && alpha < chapter, `# ${String(alpha)} below ${String(chapter)}`);
    assert.equal(bravo, alpha);
    assert.ok(charlie < alpha);
    assert.equal(charlie, body);
    assert.equal(delta, body);
  });
});
