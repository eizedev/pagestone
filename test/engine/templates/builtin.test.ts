// The built-in templates and their examples: every example in examples/ is a valid request that
// renders with its template, each template has its page with the report's title and the page
// numbers, a title reaches the stylesheet only escaped for CSS, and a landscape page raises the
// columns of a pivot unless the operator set them.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { BlockError } from "../../../src/engine/blocks/limits.ts";
import { resolveLocale } from "../../../src/engine/locale/resolve.ts";
import { validateRequest } from "../../../src/engine/schema/validate.ts";
import type { Block, Report } from "../../../src/engine/schema/types.ts";
import { builtinTemplates } from "../../../src/engine/templates/builtin.ts";
import { createCatalogue, type Template } from "../../../src/engine/templates/catalogue.ts";
import { renderDocument } from "../../../src/engine/templates/document.ts";
import { TEMPLATE_FILTERS } from "../../../src/engine/templates/filters.ts";
import { cssName } from "../../../src/engine/tokens/css.ts";
import { documentOf, examples } from "./examples.ts";

const cssEscape = TEMPLATE_FILTERS.css_escape;

test("a template measures the total of line items in the size its CSS prints it in", () => {
  const sizes = Object.values(builtinTemplates()).map(({ name, files, lineItemsTotalSize }) => {
    const css = Object.values(files).join("\n");
    const printed = /\.ps-lineitems-total td \{[^}]*font-size: var\((--[\w-]+)\)/.exec(css)?.[1];
    return {
      name,
      printed,
      measured: lineItemsTotalSize && cssName(lineItemsTotalSize.split(".")),
    };
  });
  assert.ok(sizes.some(({ printed }) => printed !== undefined));
  for (const { name, printed, measured } of sizes) assert.equal(measured, printed, name);
});

suite("the examples", () => {
  test("one for each built-in template, named after it, beside the showcase and the wide tables", () => {
    const { showcase, "wide-tables": wide, ...others } = Object.fromEntries(examples());
    assert.ok(showcase && wide);
    assert.deepEqual(Object.keys(others).sort(), Object.keys(builtinTemplates()).sort());
    for (const [name, request] of Object.entries(others)) {
      assert.equal(request.template ?? "report", name);
    }
  });

  test("each is a valid request that renders with its template", async () => {
    for (const [name, request] of examples()) {
      const result = validateRequest(request);
      assert.ok(result.valid, `${name}: ${JSON.stringify(result.valid || result.errors)}`);
      assert.match(await documentOf(request), /^<!doctype html>/, name);
    }
  });

  test("each fixes its locale and time zone, so it prints the same anywhere", () => {
    for (const [name, request] of examples()) {
      assert.ok(request.locale?.tag && request.locale.timeZone, name);
    }
  });
});

const text = (content: string): Block => ({ type: "text", format: "markdown", content });
const CONTEXT = { locale: resolveLocale({ tag: "en-GB" }), data: () => undefined };
const report = (title?: string): Report => ({
  schemaVersion: 1,
  ...(title === undefined ? {} : { title }),
  sections: [{ title: "Overview", blocks: [text("Hello")] }],
});

suite("the page of the built-in templates", () => {
  test("each numbers its pages and names the report's title at the top", async () => {
    for (const template of Object.keys(builtinTemplates())) {
      const html = await renderDocument({ report: report("Q4"), template }, CONTEXT);
      assert.match(html, /@bottom-right \{\s*content: counter\(page\) " \/ " counter\(pages\);/);
      assert.match(html, /@page \{ @top-left \{ content: "Q4"; \} \}/, template);
    }
  });

  test("without a title, the header stays empty", async () => {
    const html = await renderDocument({ report: report() }, CONTEXT);
    assert.doesNotMatch(html, /@top-left \{ content: "/);
  });

  test("a title reaches the stylesheet escaped for CSS, never as markup", async () => {
    const title = '"; } </style><script>x()</script> \\ é';
    const html = await renderDocument({ report: report(title) }, CONTEXT);
    // one style element, closed once, and no script: the title cannot end either
    assert.equal(html.match(/<\/style>/g)?.length, 1);
    assert.doesNotMatch(html, /<script/);
    assert.ok(html.includes(`content: "${cssEscape(title)}";`));
  });

  test("a long title is cut short in the header, the headline keeps it whole", async () => {
    const title = "Quarter ".repeat(20).trim();
    const html = await renderDocument({ report: report(title) }, CONTEXT);
    assert.ok(html.includes(`content: "${cssEscape(`${title.slice(0, 79)}…`)}";`));
    assert.ok(html.includes(`<h1 class="ps-report-title">${title}</h1>`));
  });

  test("the landscape report turns the design's page", async () => {
    const html = await renderDocument({ report: report(), template: "report-landscape" }, CONTEXT);
    assert.match(html, /size: var\(--ps-page-height\) var\(--ps-page-width\);/);
  });
});

suite("css_escape", () => {
  test("keeps letters, digits and spaces, and escapes every other character", () => {
    assert.equal(cssEscape("Q4 2026"), "Q4 2026");
    assert.equal(cssEscape('a"b'), "a\\22 b");
    assert.equal(cssEscape("\\"), "\\5c ");
    assert.equal(cssEscape("\n<}"), "\\a \\3c \\7d ");
    // a character beyond the first plane is one escape, not two halves
    assert.equal(cssEscape("😀"), "\\1f600 ");
    // nothing prints as nothing, as Liquid's escape filter prints it
    assert.equal(cssEscape(undefined), "");
    assert.equal(cssEscape(null), "");
  });

  test("leaves nothing HTML escaping would change", () => {
    const escaped = cssEscape(`&<>"'\`=/ äöü`);
    assert.match(escaped, /^[A-Za-z0-9 \\]*$/);
  });
});

suite("a template's block limits", () => {
  const months = Array.from({ length: 13 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`);
  const sales = {
    columns: ["month", "region", "amount"],
    rows: months.map((month) => [month, "North", 10]),
  };
  const context = { ...CONTEXT, data: () => sales };
  const pivot: Block = {
    type: "pivot",
    data: "sales",
    view: { rows: ["region"], cols: ["month"], values: [{ field: "amount", agg: "sum" }] },
  };
  const wide: Report = { schemaVersion: 1, sections: [{ blocks: [pivot] }] };
  const tooWide = (error: unknown) =>
    error instanceof BlockError && error.code === "block-too-large";

  test("a landscape page prints more columns of a pivot than a portrait one", async () => {
    await assert.rejects(renderDocument({ report: wide }, context), tooWide);
    const html = await renderDocument({ report: wide, template: "report-landscape" }, context);
    assert.match(html, /2026-13/);
  });

  test("a limit the operator set wins over the template's", async () => {
    const operator = { ...context, limits: { pivotValueColumns: 12 } };
    await assert.rejects(
      renderDocument({ report: wide, template: "report-landscape" }, operator),
      tooWide,
    );
  });

  test("are whole numbers over 0, of the limits a page decides", () => {
    const plain: Template = {
      name: "plain",
      version: "1.0.0",
      fields: {},
      entry: "main.liquid",
      files: { "main.liquid": "" },
    };
    const limits = (blockLimits: unknown) => () =>
      createCatalogue([{ ...plain, blockLimits } as Template]);
    assert.doesNotThrow(limits({ pivotValueColumns: 20 }));
    const notMaps = [null, [], "", 18];
    for (const bad of [
      { pivotValueColumns: 0 },
      { pivotValueColumns: 1.5 },
      { tableRows: 5 },
      ...notMaps,
    ]) {
      assert.throws(limits(bad), TypeError, JSON.stringify(bad));
    }
  });
});
