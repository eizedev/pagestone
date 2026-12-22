// The print budget of a whole report: what all its blocks print together, counted before the PDF
// engine is touched, and its pages, capped while printing. Each limit is tested at its edge and one
// past it, and the cells of several blocks are tested to add up. renderPdf's options, the error a
// caller is told and the pages are in budget-render.test.ts.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { BLOCK_LIMITS } from "../../src/engine/blocks/limits.ts";
import { budgetCounter, printBudget } from "../../src/engine/budget.ts";
import type { Cell } from "../../src/engine/data/table.ts";
import { TEXT_LIMITS } from "../../src/engine/text/limits.ts";
import { pngHeader } from "./blocks/helpers.ts";
import { context, over, report, SERVICES, table } from "./budget-helpers.ts";
import { read } from "./docs-pages.ts";
import {
  PRINT_BUDGET,
  renderDocument,
  type Block,
  type PrintBudget,
} from "../../src/engine/index.ts";

/** The cells of a table block over SERVICES: (header + rows + total) times two columns. */
const TABLE: Block = { type: "table", data: "services", limit: 4 };
const TABLE_CELLS = (1 + 4) * 2;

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

  test("the size of a table, header and total included, is checked before its cells are read", async () => {
    let read = 0;
    const row: Cell[] = [];
    Object.defineProperty(row, 0, { get: () => (read++, 1), enumerable: true });
    const rows = Array.from({ length: 50 }, () => row);
    const total = { label: "Total", columns: ["n"] };
    const block: Block = { type: "table", data: "services", columns: [{ column: "n" }], total };
    const render = (printedCells: number) =>
      renderDocument(report(block), context({ columns: ["n"], rows }), {
        budget: { printedCells },
      });
    await render(52);
    assert.ok(read > 0);
    read = 0;
    await over(render(51), {
      setting: "printedCells",
      limit: 51,
      counted: 52,
      path: "/sections/1/blocks/0",
    });
    assert.equal(read, 0);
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

suite("images, diagrams and charts", () => {
  for (const setting of ["images", "diagrams", "charts"] as const) {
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

test("the pixels of all images count, also in a column, with the place of the image over them", async () => {
  const image = (width: number): Block => ({
    type: "image",
    mediaType: "image/png",
    content: pngHeader(width, 100),
    alt: "",
  });
  const inColumns = { type: "columns", columns: [{ blocks: [] }, { blocks: [image(40)] }] };
  const blocks = [image(60), inColumns as Block];
  await renderDocument(report(...blocks), context(), { budget: { totalImagePixels: 10_000 } });
  await over(
    renderDocument(report(...blocks), context(), { budget: { totalImagePixels: 9_999 } }),
    {
      setting: "totalImagePixels",
      limit: 9_999,
      counted: 10_000,
      path: "/sections/1/blocks/1/columns/1/blocks/0",
    },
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
