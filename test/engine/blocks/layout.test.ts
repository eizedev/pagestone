// The layout blocks: columns of content blocks, a page break and a cover with its logo. A block in
// a column renders as it would in a section, counts against the same print budget, and an error in
// it names its place through the column.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { countReport } from "../../../src/engine/blocks/render.ts";
import { budgetCounter, printBudget } from "../../../src/engine/budget.ts";
import {
  BlockError,
  renderBlock,
  renderDocument,
  ReportTooLargeError,
  resolveLocale,
  type Block,
  type BlockContext,
  type ColumnsBlock,
  type Report,
  type Table,
  validateReport,
  validateRequest,
} from "../../../src/engine/index.ts";
import { LIMITS } from "../../../src/engine/schema/limits.ts";
import { fails, pngHeader } from "./helpers.ts";

const services: Table = { columns: ["service"], rows: [["Web"], ["Mail"]] };
const context: BlockContext = {
  locale: resolveLocale({ tag: "en-GB" }),
  data: (name) => new Map([["services", services]]).get(name),
};
const render = (block: Block, given: Partial<BlockContext> = {}) =>
  renderBlock(block, { ...context, ...given });

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGNQTX79//9/AAx6BHE7f23gAAAAAElFTkSuQmCC";

const twoColumns = (left: ColumnsBlock["columns"][number]["blocks"]): ColumnsBlock => ({
  type: "columns",
  columns: [{ width: 2, blocks: left }, { blocks: [{ type: "heading", text: "<Side>" }] }],
});

suite("columns", () => {
  test("columns side by side at their shares, each block rendered as in a section", () => {
    const html = render(twoColumns([{ type: "address", lines: ["A"] }]));
    assert.equal(
      html,
      '<div class="ps-columns" style="grid-template-columns: minmax(0, 2fr) minmax(0, 1fr)">' +
        '<div class="ps-column"><div class="ps-address"><address>A</address></div></div>' +
        '<div class="ps-column"><h1 class="ps-heading">&lt;Side&gt;</h1></div></div>',
    );
  });

  test("a width that is no whole number from 1 to 12 never reaches the style", () => {
    for (const width of [0, 13, 1.5, Number.NaN]) {
      const block = { type: "columns", columns: [{ width, blocks: [] }, { blocks: [] }] } as Block;
      fails(() => render(block), "block-value", "/columns/0/width");
    }
  });

  test("an error in a column's block names its place through the column", async () => {
    const missing = twoColumns([
      { type: "heading", text: "x" },
      { type: "table", data: "none" },
    ]);
    fails(() => render(missing), "block-data-missing", "/columns/0/blocks/1/data");
    const report = { schemaVersion: 1 as const, sections: [{ blocks: [missing] }] };
    await assert.rejects(renderDocument({ report }, context), (error: unknown) => {
      assert.ok(error instanceof BlockError);
      assert.equal(error.path, "/sections/0/blocks/0/columns/0/blocks/1/data");
      return true;
    });
    // a wrong width fails first, in a report as on its own, before any block of the columns renders
    const [first, ...rest] = missing.columns;
    const wide: ColumnsBlock = {
      ...missing,
      columns: [{ blocks: first?.blocks ?? [], width: 13 }, ...rest],
    };
    await assert.rejects(
      renderDocument({ report: { ...report, sections: [{ blocks: [wide] }] } }, context),
      (error: unknown) => {
        assert.ok(error instanceof BlockError);
        assert.equal(error.path, "/sections/0/blocks/0/columns/0/width");
        return true;
      },
    );
  });
});

suite("columns and the print budget", () => {
  test("a column's blocks count against the report's budget, images before any block renders", async () => {
    const image: Block = { type: "image", mediaType: "image/png", content: PNG, alt: "" };
    const budget = budgetCounter(printBudget({ images: 1 }));
    // an SVG block counts as an image too
    const drawing: Block = { type: "svg", content: "", alt: "" };
    const blocks = [drawing, twoColumns([{ type: "heading", text: "x" }, image])];
    assert.throws(
      () => {
        countReport({ schemaVersion: 1, sections: [{ blocks }] }, budget);
      },
      (error: unknown) =>
        error instanceof ReportTooLargeError &&
        error.path === "/sections/0/blocks/1/columns/0/blocks/1",
    );
    // a table in a column prints cells: a header and two rows of one column
    const table = twoColumns([{ type: "table", data: "services" }]);
    const report = { schemaVersion: 1 as const, sections: [{ blocks: [table] }] };
    await renderDocument({ report }, context, { budget: { printedCells: 3 } });
    await assert.rejects(
      renderDocument({ report }, context, { budget: { printedCells: 2 } }),
      (error: unknown) =>
        error instanceof ReportTooLargeError &&
        error.path === "/sections/0/blocks/0/columns/0/blocks/0",
    );
  });
});

suite("page break and cover", () => {
  test("a page break is an empty element that ends the page", () => {
    assert.equal(render({ type: "pagebreak" }), '<div class="ps-pagebreak"></div>');
  });

  test("a cover: its title, subtitle and details, escaped, with the dates in the locale", () => {
    const html = render({
      type: "cover",
      title: "Report <Q4>",
      subtitle: "Services & more",
      details: [{ label: "Date", value: "2026-12-31", date: { style: "long" } }],
    });
    assert.equal(
      html,
      '<div class="ps-cover"><div class="ps-cover-head"><h1 class="ps-cover-title">Report &lt;Q4&gt;</h1>' +
        '<p class="ps-cover-subtitle">Services &amp; more</p></div>' +
        '<dl class="ps-keyvalue"><div><dt>Date</dt><dd>31 December 2026</dd></div></dl></div>',
    );
    assert.equal(
      render({ type: "cover", title: "Report" }),
      '<div class="ps-cover"><div class="ps-cover-head"><h1 class="ps-cover-title">Report</h1></div></div>',
    );
  });

  test("a cover's details count as cells and fail at their field", () => {
    const budget = budgetCounter(printBudget({ printedCells: 2 }));
    render({ type: "cover", title: "x", details: [{ label: "a", value: "1" }] }, { budget });
    assert.equal(budget.room("printedCells"), 0);
    const bad = { type: "cover", title: "x", details: [{ label: "a", value: "x", number: {} }] };
    fails(() => render(bad as Block), "block-value", "/details/0/value");
  });
});

/** A cover's own logo, and the operator's. */
const logo = { mediaType: "image/png", content: PNG, alt: "Acme <Ltd>" } as const;
const operator = { mediaType: "image/png", content: PNG, alt: "Operator" } as const;

suite("a cover's logo", () => {
  const head = (alt: string) =>
    `<div class="ps-cover"><div class="ps-cover-head"><img class="ps-cover-logo" src="data:image/png;base64,${PNG}" alt="${alt}"><h1 class="ps-cover-title">Report</h1></div></div>`;

  test("stands above the title as an <img> with a checked data: address and its alternative text", () => {
    assert.equal(render({ type: "cover", title: "Report", logo }), head("Acme &lt;Ltd&gt;"));
  });

  test("is the cover's own, else the operator's, else none", () => {
    assert.equal(
      render({ type: "cover", title: "Report", logo }, { logo: operator }),
      head("Acme &lt;Ltd&gt;"),
    );
    assert.equal(render({ type: "cover", title: "Report" }, { logo: operator }), head("Operator"));
    assert.doesNotMatch(render({ type: "cover", title: "Report" }), /<img/);
  });

  test("passes the checks of an image block, and a fault of the cover's own logo names its field", () => {
    const cover = (content: string) =>
      ({ type: "cover", title: "x", logo: { ...logo, content } }) as Block;
    fails(() => render(cover("not base64!")), "block-image", "/logo/content");
    fails(() => render(cover(pngHeader(10_000, 10_000))), "block-too-large", "/logo/content");
    const jpeg = { type: "cover", title: "x", logo: { ...logo, mediaType: "image/jpeg" } };
    fails(() => render(jpeg as Block), "block-image", "/logo/content");
  });

  test("is a picture in the schema as an image block's, or an SVG, without a width", () => {
    const paths = (given: unknown) => {
      const report = {
        schemaVersion: 1,
        sections: [{ blocks: [{ type: "cover", title: "x", logo: given }] }],
      };
      const result = validateReport(report);
      return result.valid ? [] : result.errors.map((error) => error.path);
    };
    assert.deepEqual(paths(logo), []);
    const at = "/sections/0/blocks/0/logo";
    assert.deepEqual(paths({ ...logo, mediaType: "image/svg+xml" }), []);
    assert.ok(paths({ ...logo, mediaType: "image/gif" }).includes(`${at}/mediaType`));
    assert.ok(paths({ ...logo, content: "a b" }).includes(`${at}/content`));
    assert.ok(paths({ mediaType: "image/png", content: PNG }).includes(`${at}/alt`));
    assert.ok(paths({ ...logo, width: 50 }).includes(`${at}/width`));
  });
});

suite("a cover's logo and the print budget", () => {
  test("counts as one image, and its pixels and bytes with those of every image", () => {
    const count = (block: Block, given: Partial<BlockContext> = {}) => {
      const budget = budgetCounter(printBudget({ images: 1 }));
      countReport({ schemaVersion: 1, sections: [{ blocks: [block] }] }, budget, given);
      return budget.room("images");
    };
    assert.equal(count({ type: "cover", title: "x", logo }), 0);
    assert.equal(count({ type: "cover", title: "x" }, { logo: operator }), 0);
    assert.equal(count({ type: "cover", title: "x" }), 1);
    const budget = budgetCounter(printBudget({ totalImagePixels: 2 }));
    render({ type: "cover", title: "x" }, { logo: operator, budget });
    assert.equal(budget.room("totalImagePixels"), 0);
    // and its bytes with those of every image
    const size = Buffer.from(operator.content, "base64").length;
    const bytes = budgetCounter(printBudget({ totalImageBytes: size }));
    render({ type: "cover", title: "x" }, { logo: operator, budget: bytes });
    assert.equal(bytes.room("totalImageBytes"), 0);
  });

  test("an operator's logo on a report with images already up to the budget fails before any block renders", async () => {
    const image: Block = { type: "image", mediaType: "image/png", content: PNG, alt: "" };
    const report: Report = {
      schemaVersion: 1,
      sections: [{ blocks: [{ type: "cover", title: "x" }, image] }],
    };
    await assert.rejects(
      renderDocument({ report }, { ...context, logo: operator }, { budget: { images: 1 } }),
      (error: unknown) =>
        error instanceof ReportTooLargeError && error.path === "/sections/0/blocks/1",
    );
    // without the operator's logo, the same report fits
    await renderDocument({ report }, context, { budget: { images: 1 } });
  });
});

suite("a cover's SVG logo", () => {
  test("is checked as an svg block is, and fills the frame in its proportions", () => {
    const drawn = (viewBox: string, inside = "<rect width='4' height='1'/>") => {
      const svg = `\uFEFF<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${inside}</svg>`;
      const content = Buffer.from(svg).toString("base64");
      const own = { mediaType: "image/svg+xml", content, alt: "Acme" } as const;
      return render({ type: "cover", title: "x", logo: own });
    };
    const size = (viewBox: string) => {
      const html = drawn(viewBox);
      const [, data = ""] =
        /class="ps-cover-logo" src="data:image\/svg\+xml;base64,([^"]+)"/.exec(html) ?? [];
      const image = Buffer.from(data, "base64").toString();
      return [/ width="(\d+)"/, / height="(\d+)"/].map((at) => Number(at.exec(image)?.[1]));
    };
    // larger than any frame, so the frame of the logo tokens bounds it, wide and tall
    assert.deepEqual(size("0 0 4 1"), [2000, 500]);
    assert.deepEqual(size("0 0 1 4"), [500, 2000]);
    assert.deepEqual(size("0 0 4000 1000"), [4000, 1000]);
    fails(() => drawn("0 0 4 1", "<script/>"), "block-image", "/logo/content");
    fails(
      () => drawn("0 0 4 1", '<image href="https://example.com/a.png"/>'),
      "block-image",
      "/logo/content",
    );
    const text = { ...logo, mediaType: "image/svg+xml", content: "<svg/>" } as const;
    fails(() => render({ type: "cover", title: "x", logo: text }), "block-image", "/logo/content");
  });

  test("counts as an svg block does: one image, its bytes and its drawing cost", () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 1"><rect/><rect/></svg>';
    const content = Buffer.from(svg).toString("base64");
    const drawing = { mediaType: "image/svg+xml", content, alt: "" } as const;
    const left = (block: Block, given: Partial<BlockContext> = {}) => {
      const budget = budgetCounter(printBudget());
      render(block, { ...given, budget });
      return (["totalSvgBytes", "drawingCost", "totalImageBytes"] as const).map((setting) =>
        budget.room(setting),
      );
    };
    const block = left({ type: "svg", content: svg, alt: "" });
    assert.deepEqual(left({ type: "cover", title: "x", logo: drawing }), block);
    assert.deepEqual(left({ type: "cover", title: "x" }, { logo: drawing }), block);
    assert.notDeepEqual(block, left({ type: "pagebreak" }));
  });
});

suite("in the schema", () => {
  const report = (...blocks: unknown[]) => ({ schemaVersion: 1, sections: [{ blocks }] });
  const column = (...blocks: unknown[]) => ({
    type: "columns",
    columns: [{ blocks }, { blocks: [] }],
  });

  test("a column holds content blocks, checked by their own schemas", () => {
    const valid = report(column({ type: "heading", text: "x" }, { type: "address", lines: ["y"] }));
    assert.equal(validateReport(valid).valid, true);
    const broken = validateReport(report(column({ type: "heading", text: "x", level: 4 })));
    assert.deepEqual(broken.valid ? [] : broken.errors.map((error) => error.path), [
      "/sections/0/blocks/0/columns/0/blocks/0/level",
    ]);
  });

  test("no columns, page break or cover in a column", () => {
    for (const inner of [column(), { type: "pagebreak" }, { type: "cover", title: "x" }]) {
      const result = validateReport(report(column(inner)));
      if (result.valid) assert.fail(JSON.stringify(inner));
      const paths = result.errors.map((error) => error.path);
      assert.ok(paths.includes("/sections/0/blocks/0/columns/0/blocks/0/type"), String(paths));
    }
  });

  test("a request names the data set of a block in a column", () => {
    const table = { type: "table", data: "missing" };
    const request = { schemaVersion: 1, report: report(column(table)) };
    const result = validateRequest(request);
    assert.deepEqual(result.valid ? [] : result.errors.map(({ path, code }) => `${path} ${code}`), [
      "/report/sections/0/blocks/0/columns/0/blocks/0/data block-data-missing",
    ]);
  });

  test("a picture in a column may be as large as one in a section", () => {
    // larger than any other text a report may hold
    const content = "A".repeat(2 * LIMITS.text + 4);
    const image = { type: "image", mediaType: "image/png", content, alt: "" };
    assert.equal(validateReport(report(image)).valid, true);
    assert.equal(validateReport(report(column(image))).valid, true);
  });
});
