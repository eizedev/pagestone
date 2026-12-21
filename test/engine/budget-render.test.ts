// The print budget and the block limits as renderPdf takes them from its options, the error a
// caller is told, and the pages, capped while Chromium prints.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import type { BlockLimits } from "../../src/engine/blocks/limits.ts";
import {
  describeError,
  renderDocument,
  renderPdf,
  ReportTooLargeError,
  validateRequest,
  type Block,
  type ChromiumEngine,
  type PdfEngine,
  type PdfJob,
  type RenderRequest,
} from "../../src/engine/index.ts";
import { context, over, report } from "./budget-helpers.ts";
import { testEngine } from "./pdf/trap.ts";

/** The request of a report with the blocks given, over four rows of the data set. */
function request(blocks: Block[]): { request: RenderRequest; contents: Map<string, Uint8Array> } {
  const csv = "service,uptime\nMail,99.5\nWeb,99.9\nDNS,99.99\nVPN,98\n";
  const checked = validateRequest({
    schemaVersion: 1,
    report: { schemaVersion: 1, sections: [{ blocks }] },
    data: [{ name: "services", format: "csv" }],
  });
  assert.ok(checked.valid, JSON.stringify(checked));
  return {
    request: checked.value,
    contents: new Map([["services", new TextEncoder().encode(csv)]]),
  };
}

suite("renderPdf", () => {
  test("a report over its budget fails before the engine prints, and the engine gets the page cap", async () => {
    const jobs: PdfJob[] = [];
    const recorder: PdfEngine = {
      start: () => Promise.resolve(),
      print: (_html, job = {}) => {
        jobs.push(job);
        return Promise.resolve(new Uint8Array());
      },
      close: () => Promise.resolve(),
    };
    const { request: given, contents } = request([{ type: "table", data: "services" }]);
    await renderPdf(given, { engine: recorder, contents, budget: { pages: 7 } });
    assert.equal(jobs[0]?.maxPages, 7);
    await over(renderPdf(given, { engine: recorder, contents, budget: { printedCells: 9 } }), {
      setting: "printedCells",
      limit: 9,
      counted: 10,
      path: "/sections/0/blocks/0",
    });
    assert.equal(jobs.length, 1);
  });
});

/** An engine that prints nothing, for renders that end before the PDF matters. */
const blank: PdfEngine = {
  start: () => Promise.resolve(),
  print: () => Promise.resolve(new Uint8Array()),
  close: () => Promise.resolve(),
};

suite("the block limits of the options", () => {
  test("bound each block as the budget bounds the report", async () => {
    const { request: given, contents } = request([{ type: "table", data: "services" }]);
    await assert.rejects(
      renderPdf(given, { engine: blank, contents, blockLimits: { tableRows: 3 } }),
      { code: "block-too-large" },
    );
  });

  test("are refused before any data is read when one is no whole number of at least 1, or no block limit", async () => {
    // no contents: a render that read the data first would fail on the missing file
    const { request: given } = request([{ type: "table", data: "services" }]);
    const wrong: [Partial<BlockLimits>, RegExp][] = [
      [{ pivotCells: 0 }, /^pivotCells must be a whole number of at least 1$/],
      [{ tableRows: 1.5 }, /^tableRows must be/],
      [{ imagePixels: Number.NaN }, /^imagePixels must be/],
      // a JavaScript caller's unset value would otherwise drop the limit without a word
      [{ tableRows: undefined } as unknown as Partial<BlockLimits>, /^tableRows must be/],
      [{ tablerows: 5 } as Partial<BlockLimits>, /^tablerows is no block limit$/],
    ];
    for (const [limits, message] of wrong) {
      const refused = (error: unknown) => {
        assert.ok(error instanceof RangeError, String(error));
        assert.match(error.message, message);
        return true;
      };
      await assert.rejects(renderPdf(given, { engine: blank, blockLimits: limits }), refused);
      // renderDocument, called without renderPdf, checks them too
      const table: Block = { type: "table", data: "services" };
      await assert.rejects(renderDocument(report(table), { ...context(), limits }), refused);
    }
  });
});

suite("describeError", () => {
  test("tells a caller the setting, its limit and the count", () => {
    const error = new ReportTooLargeError("printedCells", 9, 10, "/sections/0/blocks/0");
    const budget = { setting: "printedCells", limit: 9, counted: 10 };
    const problem = describeError(error);
    assert.deepEqual(
      { ...problem, message: undefined },
      {
        code: "report-too-large",
        message: undefined,
        path: "/report/sections/0/blocks/0",
        hint: "Print less, such as fewer rows with a table's `limit`, split the report, or ask the operator to raise limits.budget.printedCells.",
        budget,
        docs: "https://pagestone.dev/reference/problems/#report-too-large",
      },
    );
    assert.match(problem?.message ?? "", /printedCells/);
  });
});

suite("pages", () => {
  let engine: ChromiumEngine;
  before(() => {
    engine = testEngine();
  });
  after(async () => {
    await engine.close();
  });

  /** A document of `pages` pages, each ending in a page break. */
  const pages = (count: number) =>
    `<!doctype html><style>@page { size: A4 } p { break-after: page }</style>` +
    Array.from({ length: count }, (_, i) => `<p>${String(i + 1)}</p>`).join("");

  test("a document at the page limit prints, one page past it fails", async () => {
    await engine.print(pages(3), { maxPages: 3 });
    await over(engine.print(pages(4), { maxPages: 3 }), { setting: "pages", limit: 3, counted: 4 });
  });

  test("a document far past the limit is printed only to one page past it", async () => {
    await over(engine.print(pages(40), { maxPages: 3 }), {
      setting: "pages",
      limit: 3,
      counted: 4,
    });
  });

  test("without a limit, every page prints", async () => {
    const pdf = await engine.print(pages(5));
    assert.equal(
      Buffer.from(pdf)
        .toString("latin1")
        .match(/\/Type\s*\/Page[^s]/g)?.length,
      5,
    );
  });
});
