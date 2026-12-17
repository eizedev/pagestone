// The print budget of a whole report: what all its blocks print together, counted before the PDF
// engine is touched, and its pages, capped while printing. Each limit is tested at its edge and one
// past it, and the cells of several blocks are tested to add up.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import { BLOCK_LIMITS, type BlockLimits } from "../../src/engine/blocks/limits.ts";
import { countBlock } from "../../src/engine/blocks/render.ts";
import { budgetCounter, printBudget } from "../../src/engine/budget.ts";
import { TEXT_LIMITS } from "../../src/engine/text/limits.ts";
import { read } from "./docs-pages.ts";
import {
  createChromiumEngine,
  PRINT_BUDGET,
  describeError,
  renderDocument,
  renderPdf,
  ReportTooLargeError,
  resolveLocale,
  validateRequest,
  type Block,
  type BudgetSetting,
  type ChromiumEngine,
  type PdfEngine,
  type PdfJob,
  type PrintBudget,
  type RenderRequest,
  type Table,
} from "../../src/engine/index.ts";

/** A data set of `rows` rows and two columns. */
const table = (rows: number): Table => ({
  columns: ["service", "uptime"],
  rows: Array.from({ length: rows }, (_, i) => [`Service ${String(i)}`, 99 + i / 1000]),
});

const SERVICES = table(10);

/** The cells of a table block over SERVICES: (header + rows + total) times two columns. */
const TABLE: Block = { type: "table", data: "services", limit: 4 };
const TABLE_CELLS = (1 + 4) * 2;

const context = (data: Table = SERVICES) => ({
  locale: resolveLocale({ tag: "en-GB" }),
  data: (name: string) => new Map([["services", data]]).get(name),
});

const report = (...blocks: Block[]) => ({
  report: {
    schemaVersion: 1 as const,
    sections: [{ blocks: [{ type: "heading", text: "Report" } as Block] }, { blocks }],
  },
});

/** Fails unless `run` rejects with a ReportTooLargeError of these fields. */
async function over(
  run: Promise<unknown>,
  expected: { setting: BudgetSetting; limit: number; counted: number; path?: string },
): Promise<void> {
  await assert.rejects(run, (error: unknown) => {
    assert.ok(error instanceof ReportTooLargeError, String(error));
    assert.equal(error.code, "report-too-large");
    const { setting, limit, counted, path } = error;
    assert.deepEqual({ setting, limit, counted, path }, { path: "", ...expected });
    return true;
  });
}

/**
 * Renders the blocks with a budget of `cells` printed cells, then fails them with one cell less,
 * at the block at `path` (in the second section of the report), counting `cells`.
 */
async function atTheEdge(blocks: Block[], cells: number, at: number, data = SERVICES) {
  const budget = (printedCells: number) => ({ budget: { printedCells } });
  await renderDocument(report(...blocks), context(data), budget(cells));
  await over(renderDocument(report(...blocks), context(data), budget(cells - 1)), {
    setting: "printedCells",
    limit: cells - 1,
    counted: cells,
    path: `/sections/1/blocks/${String(at)}`,
  });
}

suite("printed cells of tables", () => {
  test("a table at the limit renders, one cell past it fails at the table", async () => {
    await atTheEdge([TABLE], TABLE_CELLS, 0);
  });

  test("a total row counts as a printed row", async () => {
    const total: Block = { ...TABLE, total: { label: "Total", columns: ["uptime"] } };
    await atTheEdge([total], TABLE_CELLS + 2, 0);
  });

  test("several tables add up, and the report fails at the one that went over", async () => {
    await atTheEdge([TABLE, TABLE, TABLE], 3 * TABLE_CELLS, 2);
  });
});

suite("printed cells of pivots and text", () => {
  // one column of row labels and one of values: the header, two services and the grand total
  const pivot: Block = {
    type: "pivot",
    data: "services",
    view: { rows: ["service"], values: [{ field: "uptime", agg: "sum" }] },
  };
  const PIVOT_CELLS = (1 + 2 + 1) * 2;
  // two rows of the table: (1 + 2) * 2 cells
  const small: Block = { ...TABLE, limit: 2 };

  test("a pivot's cells add up with a table's; pivotkit stops at the room left", async () => {
    await atTheEdge([small, pivot], 6 + PIVOT_CELLS, 1, table(2));
  });

  test("a pivot of many groups stops inside pivotkit, before it is printed", async () => {
    // 50 services print 52 rows of two cells; a stop in printTable would count all of them
    await over(
      renderDocument(report(pivot), context(table(50)), { budget: { printedCells: 10 } }),
      {
        setting: "printedCells",
        limit: 10,
        counted: 11,
        path: "/sections/1/blocks/0",
      },
    );
  });

  test("a report at its limit leaves no room for a pivot", async () => {
    await over(
      renderDocument(report(small, pivot), context(table(2)), { budget: { printedCells: 6 } }),
      {
        setting: "printedCells",
        limit: 6,
        counted: 7,
        path: "/sections/1/blocks/1",
      },
    );
  });

  test("the cells of tables in text blocks count, in HTML and in Markdown", async () => {
    const html: Block = {
      type: "text",
      format: "html",
      content: "<table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr></table>",
    };
    const markdown: Block = {
      type: "text",
      format: "markdown",
      content: "| a | b |\n| - | - |\n| 1 | 2 |",
    };
    await atTheEdge([html, markdown, TABLE], 8 + TABLE_CELLS, 2);
    await atTheEdge([html, markdown], 8, 1);
  });
});

suite("images and diagrams", () => {
  for (const setting of ["images", "diagrams"] as const) {
    test(`${setting}: as many as the limit count, one more fails`, () => {
      const budget = budgetCounter(printBudget({ [setting]: 2 }));
      budget.count(setting, 1);
      budget.count(setting, 1);
      assert.equal(budget.room(setting), 0);
      assert.throws(
        () => {
          budget.count(setting, 1);
        },
        { code: "report-too-large", setting, limit: 2, counted: 3 },
      );
    });
  }
});

test("an image block and an SVG block each count as an image", () => {
  const budget = budgetCounter(printBudget({ images: 1 }));
  countBlock({ type: "image", mediaType: "image/png", content: "", alt: "" }, budget);
  assert.throws(
    () => {
      countBlock({ type: "svg", content: "", alt: "" }, budget);
    },
    { code: "report-too-large", setting: "images", limit: 1, counted: 2 },
  );
});

suite("the budget's settings", () => {
  test("the limits page names every setting with its default", async () => {
    const page = await read("docs/concepts/limits.md");
    const rows = [...page.matchAll(/^\| `(\w+)` \| ([\d,]+) \|/gm)].map(([, name, value]) => [
      name,
      Number(value?.replaceAll(",", "")),
    ]);
    assert.deepEqual(Object.fromEntries(rows), PRINT_BUDGET);
  });

  test("by default no block prints more than the whole report may", () => {
    const { tableRows, pivotRows, pivotCells } = BLOCK_LIMITS;
    for (const guard of [tableRows, pivotRows, pivotCells, TEXT_LIMITS.tableCells]) {
      assert.ok(guard <= PRINT_BUDGET.printedCells, `${String(guard)} is over the budget`);
    }
  });

  test("a limit that is no whole number of at least 0 is refused, 0 forbids what it counts", () => {
    for (const bad of [-1, 1.5, Number.NaN, Infinity]) {
      assert.throws(() => printBudget({ pages: bad }), RangeError);
    }
    assert.throws(() => printBudget({ printedcells: 5 } as Partial<PrintBudget>), RangeError);
    assert.throws(
      () => {
        budgetCounter(printBudget({ diagrams: 0 })).count("diagrams", 1);
      },
      { code: "report-too-large" },
    );
  });
});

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
        cause: "input",
        budget,
      },
    );
    assert.match(problem?.message ?? "", /printedCells/);
  });
});

suite("pages", () => {
  let engine: ChromiumEngine;
  before(() => {
    engine = createChromiumEngine();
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
