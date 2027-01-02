// The pages of a report counted before printing: the rows of its tables fill at least so many pages
// of the template's page, read from the design's tokens (templates/page-room.ts). A report whose
// rows alone fill more than the limit fails at the table before Chromium is touched; one under it
// is left to the cap while printing. The estimate must never be above the pages Chromium lays out.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import { pageRoom } from "../../src/engine/templates/page-room.ts";
import { context, over, report, table } from "./budget-helpers.ts";
import {
  builtinTemplates,
  createCatalogue,
  renderDocument,
  renderPdf,
  validateRequest,
  type Block,
  type ChromiumEngine,
  type Table,
  type TokenDocument,
} from "../../src/engine/index.ts";
import { testEngine } from "./pdf/trap.ts";
import { designOf, wearing } from "./operator-design.ts";

const ROWS = 300;
const TABLE: Block = { type: "table", data: "services", limit: ROWS };
/** The pages ROWS rows fill at least on the default design's portrait page. */
const portrait = pageRoom(undefined, "portrait");
const FILLED = Math.floor((ROWS * portrait.row) / portrait.height);

const render = (blocks: Block[], pages: number, data: Table = table(ROWS), template?: string) =>
  renderDocument({ ...report(...blocks), template }, context(data), { budget: { pages } });

test("rows that fill more pages than the limit fail at their table", async () => {
  assert.ok(FILLED >= 2, String(FILLED));
  await render([TABLE], FILLED);
  await over(render([TABLE], FILLED - 1), {
    setting: "pages",
    limit: FILLED - 1,
    counted: FILLED,
    path: "/sections/1/blocks/0",
  });
});

test("the rows of several tables add up", async () => {
  const half: Block = { ...TABLE, limit: ROWS / 2 };
  await over(render([half, half], FILLED - 1), {
    setting: "pages",
    limit: FILLED - 1,
    counted: FILLED,
    path: "/sections/1/blocks/1",
  });
});

test("a landscape page fills by the design's width", async () => {
  const landscape = pageRoom(undefined, "landscape");
  const filled = Math.floor((ROWS * landscape.row) / landscape.height);
  assert.ok(filled > FILLED);
  await over(render([TABLE], filled - 1, table(ROWS), "report-landscape"), {
    setting: "pages",
    limit: filled - 1,
    counted: filled,
    path: "/sections/1/blocks/0",
  });
});

test("rows with no text, rows beside other blocks and a template without a page count none", async () => {
  const empty: Table = { columns: ["service", "uptime"], rows: Array(ROWS).fill([null, " "]) };
  await render([TABLE], 0, empty);
  const columns = { type: "columns", columns: [{ blocks: [TABLE] }, { blocks: [] }] } as Block;
  await render([columns], 0);
  const own = { ...(builtinTemplates().report ?? assert.fail()), name: "own" };
  delete own.page;
  delete own.turnsSections;
  const catalogue = createCatalogue([own]);
  await renderDocument({ ...report(TABLE), template: "own" }, context(table(ROWS)), {
    budget: { pages: 0 },
    catalogue,
  });
});

test("the page room follows the template's design, and a template's page is checked", () => {
  const design: TokenDocument = {
    schemaVersion: 1,
    tokens: {
      font: { size: { body: { $type: "dimension", $value: { value: 16, unit: "px" } } } },
      space: { "2": { $type: "dimension", $value: { value: 0, unit: "pt" } } },
      page: { margin: { top: { $type: "dimension", $value: { value: 0, unit: "mm" } } } },
    },
  };
  const room = pageRoom(design, "portrait");
  // 16 px are 12 pt, at the default line height of 1.45
  assert.ok(Math.abs(room.row - 12 * 1.45 * 0.99) < 1e-9, String(room.row));
  assert.ok(room.height > portrait.height);
  const report = builtinTemplates().report ?? assert.fail();
  const wrong = { ...report, page: "sideways" } as unknown as typeof report;
  assert.throws(() => createCatalogue([wrong]), /portrait or landscape/);
});

/** A request of two tables of 600 rows of numbers, every seventh row without text. */
function request(template: string) {
  const rows = Array.from({ length: 600 }, (_, i) => (i % 7 === 0 ? "," : `${String(i)},1`));
  const checked = validateRequest({
    schemaVersion: 1,
    template,
    report: {
      schemaVersion: 1,
      title: "Report",
      sections: [
        {
          blocks: [
            { ...TABLE, limit: 600 },
            { ...TABLE, limit: 600 },
          ],
        },
      ],
    },
    data: [{ name: "services", format: "csv", content: ["a,b", ...rows].join("\n") }],
  });
  assert.ok(checked.valid, JSON.stringify(checked));
  return checked.value;
}

const pagesOf = (pdf: Uint8Array) =>
  Buffer.from(pdf)
    .toString("latin1")
    .match(/\/Type\s*\/Page[^s]/g)?.length ?? 0;

const tight = {
  font: {
    size: { body: { $type: "dimension", $value: { value: 6, unit: "pt" } } },
    "line-height": { body: { $type: "number", $value: 1 } },
  },
  space: { "2": { $type: "dimension", $value: { value: 0, unit: "pt" } } },
} as const;

suite("the estimate against the pages Chromium lays out", () => {
  let engine: ChromiumEngine;
  before(() => {
    engine = testEngine();
  });
  after(async () => {
    await engine.close();
  });

  for (const [template, tokens] of [
    ["report", undefined],
    ["report-landscape", undefined],
    ["sla", undefined],
    ["documentation", undefined],
    ["report", tight],
  ] as const) {
    test(`${template}${tokens ? " with small rows" : ""}: a report at its laid-out pages is not refused`, async () => {
      const given = request(template);
      const options = { engine, ...wearing(tokens && designOf(tokens)) };
      const pages = pagesOf(await renderPdf(given, { ...options, budget: { pages: 1000 } }));
      await renderPdf(given, { ...options, budget: { pages } });
    });
  }
});
