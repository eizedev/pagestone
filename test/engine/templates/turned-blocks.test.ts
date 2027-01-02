// What a turned section (#46) means before it prints: the room, the pivot columns and the count of
// pages its blocks get, and which templates turn sections, with a warning where one does not.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  builtinTemplates,
  checkRender,
  createCatalogue,
  renderDocument,
  ReportTooLargeError,
  resolveLocale,
  type Block,
  type Catalogue,
  type RenderWarning,
  type Report,
  type Template,
  type TokenDocument,
} from "../../../src/engine/index.ts";
import type { Table } from "../../../src/engine/data/table.ts";
import { pageRoom } from "../../../src/engine/templates/page-room.ts";
import { landscape, mm, text, upright, WIDE_DESIGN, type Section } from "./turned-helpers.ts";
import { wearing } from "../operator-design.ts";

const COLUMNS = Array.from({ length: 12 }, (_, i) => `c${String(i)}`);
const ROWS = 200;
const TABLE: Table = { columns: COLUMNS, rows: Array(ROWS).fill(COLUMNS.map(() => 1234567)) };

/** The document of `sections`, with the codes and paths of its warnings. */
async function documentOf(
  sections: Section[],
  options: { catalogue?: Catalogue; budget?: { pages: number } } = {},
  limits = {},
  tokens?: TokenDocument,
) {
  const warned: RenderWarning[] = [];
  const html = await renderDocument(
    { report: { schemaVersion: 1, sections }, template: options.catalogue && "own" },
    {
      locale: resolveLocale({ tag: "en-GB" }),
      data: (name) => (name === "none" ? { ...TABLE, rows: [] } : TABLE),
      warn: (warning) => warned.push(warning),
      limits,
    },
    { ...options, ...wearing(tokens, options.catalogue) },
  );
  return { html, warned: warned.map(({ code, path }) => `${code} ${path ?? ""}`) };
}

/** What only a document with a turned section holds. */
const TURNED = /class="ps-section ps-section-|@page ps-(landscape|portrait)|--ps-page-room:/;

const table: Block = { type: "table", data: "d" };

suite("the blocks of a turned section", () => {
  test("take the room of its page", async () => {
    const { warned } = await documentOf([upright("A", table), landscape("B", table)]);
    assert.deepEqual(warned, ["table-split /report/sections/0/blocks/0"]);
  });

  test("count their rows towards pages of its height", async () => {
    const { row, height } = pageRoom(undefined, "landscape");
    const pages = Math.floor((ROWS * row) / height);
    const one: Block = { ...table, columns: [{ column: "c0" }] };
    await documentOf([landscape("A", one)], { budget: { pages } });
    await assert.rejects(
      documentOf([landscape("A", one)], { budget: { pages: pages - 1 } }),
      ReportTooLargeError,
    );
    await documentOf([upright("A", one)], { budget: { pages: pages - 1 } });
  });

  test("count at least a page for each row on the smallest pages", async () => {
    const one: Block = { ...table, columns: [{ column: "c0" }] };
    const none: Block = { type: "table", data: "none" };
    for (const width of [40, 30]) {
      const page = {
        width: mm(width),
        margin: { top: mm(20), bottom: mm(20), inside: mm(2), outside: mm(2) },
      };
      const tokens: TokenDocument = { schemaVersion: 1, tokens: { page } };
      // a table without rows, then the rows of an upright section
      const sections = [landscape("A", none), upright("B", one)];
      await assert.rejects(
        documentOf(sections, { budget: { pages: 3 } }, {}, tokens),
        ReportTooLargeError,
      );
      const rows = documentOf(
        [landscape("A", one), upright("B")],
        { budget: { pages: ROWS - 1 } },
        {},
        tokens,
      );
      await assert.rejects(rows, ReportTooLargeError);
    }
  });
});

test("line items in a turned section measure their total in the size the template prints it in", async () => {
  // on a landscape page of 88 mm, the total fits beside the other columns only in smaller text
  const page = { width: mm(60), height: mm(88), margin: { inside: mm(5), outside: mm(5) } };
  const tokens: TokenDocument = { schemaVersion: 1, tokens: { page } };
  const items: Block = {
    type: "lineitems",
    currency: "GBP",
    labels: {
      description: "Item",
      quantity: "Qty",
      unitPrice: "Price",
      amount: "Amount",
      total: "Total",
    },
    items: [{ description: "Fee", quantity: 1, unitPrice: "1450000.50" }],
  };
  const small = async (template: string) => {
    const report = { schemaVersion: 1 as const, sections: [landscape("A", items)] };
    const context = { locale: resolveLocale({ tag: "en-GB" }), data: () => undefined };
    return (await renderDocument({ report, template }, context, wearing(tokens))).includes(
      'class="ps-table ps-table-small"',
    );
  };
  assert.deepEqual([await small("report"), await small("invoice")], [false, true]);
});

test("a page has a height for the count of pages, whatever the design sets", () => {
  const none = { $type: "number" as const, $value: 1e-200 };
  const page = { width: mm(20), margin: { top: mm(50), bottom: mm(50) } };
  const size = {
    body: { $type: "dimension" as const, $value: { value: 1e-200, unit: "pt" as const } },
  };
  const font = { size, "line-height": { body: none } };
  const tokens: TokenDocument = { schemaVersion: 1, tokens: { page, font, space: { "2": mm(0) } } };
  const { row, height } = pageRoom(tokens, "landscape");
  assert.equal(row, 0);
  assert.ok(height > 0);
});

/** Renders a pivot of 15 columns in `section`, with the template `own` and the operator's `limits`. */
const pivotIn = (
  section: (title: string, ...blocks: Block[]) => Section,
  limits = {},
  own?: Template,
  tokens?: TokenDocument,
) => {
  const view = { cols: ["c0"], values: [{ field: "c1", agg: "sum" }] };
  const wide: Table = {
    columns: ["c0", "c1"],
    rows: Array.from({ length: 15 }, (_, i) => [`k${String(i)}`, 1]),
  };
  return renderDocument(
    {
      report: { schemaVersion: 1, sections: [section("A", { type: "pivot", data: "d", view })] },
      template: own?.name,
    },
    { locale: resolveLocale({ tag: "en-GB" }), data: () => wide, limits },
    wearing(tokens, own && createCatalogue([own])),
  );
};

suite("the pivot columns of a turned section", () => {
  test("are those its page holds, unless the operator limits them", async () => {
    await pivotIn(landscape);
    await assert.rejects(pivotIn(upright), /12/);
    await assert.rejects(pivotIn(landscape, { pivotValueColumns: 14 }), /14/);
  });

  test("are as many more or fewer than the template's own as its page is wide", async () => {
    const report = builtinTemplates().report ?? assert.fail();
    const own = (pivotValueColumns: number): Template => ({
      ...report,
      name: "own",
      blockLimits: { pivotValueColumns },
    });
    await pivotIn(landscape, {}, own(10));
    await assert.rejects(pivotIn(landscape, {}, own(8)), /12/);
    const lying: Template = { ...own(21), page: "landscape" };
    const portrait = (...given: Parameters<typeof upright>): Section => ({
      ...upright(...given),
      orientation: "portrait",
    });
    await pivotIn(upright, {}, lying);
    await assert.rejects(pivotIn(portrait, {}, lying), /14/);
  });

  test("go with the way the page lies in a design that is wide itself", async () => {
    const { "report-landscape": turning } = builtinTemplates();
    const own: Template = { ...(turning ?? assert.fail()), name: "own" };
    // the template's own page is upright here, with its 18; the section's lies as in any report
    await pivotIn(landscape, {}, own, WIDE_DESIGN);
    const few: Template = { ...own, blockLimits: { pivotValueColumns: 14 } };
    await assert.rejects(pivotIn(landscape, {}, few, WIDE_DESIGN), /14/);
  });
});

suite("templates and turned sections", () => {
  const { turnsSections, ...report } = builtinTemplates().report ?? assert.fail();
  const own = { ...report, name: "own" };

  test("a template that does not turn them warns and prints them on its page", async () => {
    assert.equal(turnsSections, true);
    const catalogue = createCatalogue([own]);
    const sections = [landscape("A", text("a")), landscape("B", table), upright("C")];
    const { html, warned } = await documentOf(sections, { catalogue });
    assert.ok(!TURNED.test(html));
    assert.deepEqual(warned, [
      "section-not-turned /report/sections/0/orientation",
      "section-not-turned /report/sections/1/orientation",
      "table-split /report/sections/1/blocks/0",
    ]);
  });

  test("a template that does not name its page warns of any orientation", async () => {
    const { page, ...pageless } = own;
    assert.equal(page, "portrait");
    const catalogue = createCatalogue([pageless]);
    const same: Section = { ...upright("A"), orientation: "portrait" };
    const { warned } = await documentOf([same, landscape("B")], { catalogue });
    assert.deepEqual(warned, [
      "section-not-turned /report/sections/0/orientation",
      "section-not-turned /report/sections/1/orientation",
    ]);
  });

  test("a document without a turned section has none of their CSS", async () => {
    const same: Section = { ...upright("A", text("a")), orientation: "portrait" };
    const { html, warned } = await documentOf([same]);
    assert.ok(!TURNED.test(html));
    assert.ok(TURNED.test((await documentOf([landscape("A")])).html));
    assert.deepEqual(warned, []);
  });

  test("turnsSections is a flag, for a template that names its page", () => {
    const pageless = { ...own };
    delete pageless.page;
    const flag = "yes" as unknown as boolean;
    assert.throws(() => createCatalogue([{ ...own, turnsSections: flag }]), /true or false/);
    assert.throws(() => createCatalogue([{ ...pageless, turnsSections: true }]), /names its page/);
    const { stylesheet, ...fields } = own.fields;
    assert.equal(stylesheet, "required");
    assert.throws(() => createCatalogue([{ ...own, fields, turnsSections: true }]), /stylesheet/);
  });
});

test("many sections read a large design no more often than one does", async () => {
  const size = { $type: "dimension", $value: { value: 1, unit: "px" } };
  const own = Object.fromEntries(Array.from({ length: 1900 }, (_, i) => [`t${String(i)}`, size]));
  const tokens = { schemaVersion: 1, tokens: { own } } as unknown as TokenDocument;
  /** The time the check of `count` empty sections takes. */
  const timed = async (count: number) => {
    const report: Report = {
      schemaVersion: 1,
      sections: Array.from({ length: count }, () => ({ blocks: [] })),
    };
    const start = performance.now();
    await checkRender({ schemaVersion: 1, report }, wearing(tokens));
    return performance.now() - start;
  };
  await timed(1);
  // measured: about as long; 400 times when each section read the design
  assert.ok((await timed(500)) < 10 * (await timed(1)) + 100);
});
