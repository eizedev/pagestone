// A report's document from a template: the template a request picks by name, its contract, the
// fonts and the design tokens as CSS, and the request field that names the template.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { suite, test } from "node:test";
import { validateRequest } from "../../../src/engine/schema/validate.ts";
import { fontNeeds, fontStylesheet } from "../../../src/engine/fonts/embed.ts";
import { FACES, faceFile, SUBSETS, SYMBOL_FACES } from "../../../src/engine/fonts/faces.ts";
import { builtinTemplates } from "../../../src/engine/templates/builtin.ts";
import {
  createCatalogue,
  type Catalogue,
  type Template,
} from "../../../src/engine/templates/catalogue.ts";
import { renderDocument, type DocumentOptions } from "../../../src/engine/templates/document.ts";
import { resolveLocale } from "../../../src/engine/locale/resolve.ts";
import type { Block, Report } from "../../../src/engine/schema/types.ts";
import { TemplateError, type TemplateErrorCode } from "../../../src/engine/templates/limits.ts";
import { tokens } from "../../../src/engine/tokens/generated/default.ts";
import type { TokenDocument } from "../../../src/engine/schema/types.ts";
import { wearing } from "../operator-design.ts";

const text = (content: string): Block => ({ type: "text", format: "markdown", content });
const SECTIONS: Report["sections"] = [{ title: "Overview", blocks: [text("Hello")] }];
const CONTEXT = { locale: resolveLocale({ tag: "de-CH" }), data: () => undefined };

interface Input {
  readonly title?: string;
  readonly template?: string;
  readonly tokens?: TokenDocument;
  readonly sections: Report["sections"];
}

/** The document of a report with these sections, in Swiss German. */
function render(input: Input, options?: DocumentOptions): Promise<string> {
  const { title, template, tokens, sections } = input;
  const report: Report = { schemaVersion: 1, sections, ...(title === undefined ? {} : { title }) };
  return renderDocument({ report, template }, CONTEXT, { ...wearing(tokens), ...options });
}

async function rejects(rendering: Promise<string>, code: TemplateErrorCode): Promise<void> {
  await assert.rejects(rendering, (error: unknown) => {
    assert.ok(error instanceof TemplateError);
    assert.equal(error.code, code);
    return true;
  });
}

const template = (fields: Template["fields"], main = "{{ sections | size }}"): Template => ({
  name: "plain",
  version: "1.0.0",
  fields,
  entry: "main.liquid",
  files: { "main.liquid": main },
});

suite("the template a request picks", () => {
  test("the built-in report places the title, the sections and their fragments", async () => {
    const html = await render({ title: "Q3 <report>", sections: SECTIONS });
    assert.match(html, /^<!doctype html>/);
    assert.match(html, /<title>Q3 &lt;report&gt;<\/title>/);
    assert.match(html, /<h2 class="ps-section-title">Overview<\/h2>/);
    assert.match(html, /<html lang="de-CH">/);
    // a block's fragment is placed as it is, not escaped again, with the blocks' stylesheet
    assert.match(html, /<div class="ps-text"><p>Hello<\/p>\s*<\/div>/);
    assert.match(html, /\.ps-kpi \{/);
  });

  test("without a title the report has none", async () => {
    const html = await render({ sections: SECTIONS });
    assert.doesNotMatch(html, /<title>|ps-report-title"/);
  });

  for (const name of ["constructor", "toString", "__proto__", "hasOwnProperty", "missing"]) {
    test(`the name ${name} finds no template`, async () => {
      await rejects(render({ template: name, sections: SECTIONS }), "template-unknown");
    });
  }
});

suite("a template's contract", () => {
  test("an operator's catalogue replaces the built-in one", async () => {
    const catalogue = createCatalogue([template({ sections: "required" })]);
    assert.equal(await render({ template: "plain", sections: SECTIONS }, { catalogue }), "1");
    await rejects(render({ sections: SECTIONS }, { catalogue }), "template-unknown");
  });

  test("a template gets the fields of its contract and nothing else", async () => {
    const catalogue = createCatalogue([template({ sections: "required" }, "{{ stylesheet }}")]);
    await rejects(
      render({ template: "plain", sections: SECTIONS }, { catalogue }),
      "template-render",
    );
  });

  test("a required field the render lacks fails before the template runs", async () => {
    const catalogue = createCatalogue([template({ title: "required" })]);
    await rejects(
      render({ template: "plain", sections: SECTIONS }, { catalogue }),
      "template-contract",
    );
  });

  test("fragments past the output cap are refused before a worker starts", async () => {
    const sections = [{ blocks: [text("x".repeat(2048))] }];
    await rejects(render({ sections }, { limits: { outputBytes: 1024 } }), "template-output");
  });

  test("the built-in templates each have a version and a contract", () => {
    for (const each of Object.values(builtinTemplates())) {
      assert.match(each.version, /^\d+\.\d+\.\d+$/);
      assert.ok(Object.keys(each.fields).length > 0);
    }
  });
});

suite("a catalogue built by hand and a template without blocks", () => {
  test("a catalogue built by hand gets only the fields Pagestone offers, and needs its entry", async () => {
    const plain = template({ sections: "required" });
    const fields = { constructor: "required" } as unknown as Template["fields"];
    const catalogue = (offer: Template): Catalogue => ({ plain: offer });
    await rejects(
      render(
        { template: "plain", sections: SECTIONS },
        { catalogue: catalogue({ ...plain, fields }) },
      ),
      "template-contract",
    );
    await assert.rejects(
      render(
        { template: "plain", sections: SECTIONS },
        { catalogue: catalogue({ ...plain, entry: "gone" }) },
      ),
      TypeError,
    );
  });

  test("a template without sections renders no block", async () => {
    const catalogue = createCatalogue([template({ title: "optional" }, "done")]);
    // a table of an unknown data set would fail to render
    const table: Block = { type: "table", data: "missing" };
    const html = await render(
      { template: "plain", sections: [{ blocks: [table] }] },
      { catalogue },
    );
    assert.equal(html, "done");
  });
});

suite("a catalogue refuses templates that are not well-formed", () => {
  const cases: Record<string, Partial<Template>> = {
    "a name with a slash": { name: "../plain" },
    "a name in capitals": { name: "Plain" },
    "a version that is no version": { version: "1" },
    "a field no render gives": { fields: { invoice: "required" } as Template["fields"] },
    "fields that are a list": { fields: [] as unknown as Template["fields"] },
    "fields that are text": { fields: "" as unknown as Template["fields"] },
    "an entry that is no file": { entry: "other.liquid" },
    "a file name with a slash": { files: { "main.liquid": "", "a/b": "" } },
  };
  for (const [what, change] of Object.entries(cases)) {
    test(what, () => {
      assert.throws(
        () => createCatalogue([{ ...template({ sections: "required" }), ...change }]),
        TypeError,
      );
    });
  }

  test("a name offered twice", () => {
    const plain = template({ sections: "required" });
    assert.throws(() => createCatalogue([plain, plain]), TypeError);
  });

  test("names on Object.prototype stay no templates", () => {
    const catalogue = createCatalogue([template({ sections: "required" })]);
    assert.equal(Object.getPrototypeOf(catalogue), null);
    assert.equal(Object.getPrototypeOf(catalogue.plain?.files), null);
  });
});

suite("fonts and design tokens as CSS", () => {
  test("the document embeds every bundled face, each file exactly as the package has it", async () => {
    const require = createRequire(import.meta.url);
    const html = await render({ sections: SECTIONS });
    for (const face of Object.values(FACES)) {
      for (const subset of SUBSETS) {
        const data = readFileSync(require.resolve(faceFile(face, subset))).toString("base64");
        assert.ok(html.includes(`url(data:font/woff;base64,${data})`), faceFile(face, subset));
      }
    }
    // four faces, each in two subsets
    assert.equal(fontStylesheet().match(/@font-face/g)?.length, 8);
    // the families are the ones the default design names
    assert.ok(tokens.font.family.body.startsWith(`"${FACES.regular.family}"`));
    assert.ok(tokens.font.family.mono.startsWith(`"${FACES.mono.family}"`));
  });

  test("the default design comes first, the request's design after it", async () => {
    const design: TokenDocument = {
      schemaVersion: 1,
      tokens: {
        color: {
          accent: { $type: "color", $value: { colorSpace: "srgb", components: [1, 0, 0] } },
        },
      },
    };
    const html = await render({ sections: SECTIONS, tokens: design });
    const values = [...html.matchAll(/--ps-color-accent: ([^;]+);/g)].map(([, value]) => value);
    assert.equal(values.length, 2);
    assert.equal(values[0], tokens.color.accent);
    assert.notEqual(values[1], tokens.color.accent);
  });
});

/** Whether the document embeds each face of the symbol font. */
const embedsSymbols = (html: string) =>
  SYMBOL_FACES.map((face) => {
    const file = createRequire(import.meta.url).resolve(faceFile(face, "latin"));
    return html.includes(`url(data:font/woff;base64,${readFileSync(file).toString("base64")})`);
  });

suite("the symbol font in a report", () => {
  test("comes along only when the report prints a character the faces lack", async () => {
    const latin = await render({
      title: "Grüezi Łódź",
      sections: [{ blocks: [text("Café – 5 €")] }],
    });
    assert.deepEqual(embedsSymbols(latin), [false, false]);
    // a soft hyphen, variation selectors (one beyond the first plane) and spaces print nothing
    const invisible = await render({
      sections: [{ blocks: [text("Kilo\u00admeter \u00a9\ufe0f \u{e0100} 1\u2007000\u2003a")] }],
    });
    assert.deepEqual(embedsSymbols(invisible), [false, false]);
    const inText = await render({ sections: [{ blocks: [text("Target ≥ 99.9 %")] }] });
    assert.deepEqual(embedsSymbols(inText), [true, true]);
    const inTitle = await render({ title: "Q3 → Q4", sections: SECTIONS });
    assert.deepEqual(embedsSymbols(inTitle), [true, true]);
    // a text in HTML without tags keeps its references; the browser prints them as characters
    const html = (content: string): Block => ({ type: "text", format: "html", content });
    for (const content of ["a &rarr; b", "a &#10003 b"]) {
      const referenced = await render({ sections: [{ blocks: [html(content)] }] });
      assert.deepEqual(embedsSymbols(referenced), [true, true], content);
    }
    const latinReferences = await render({
      sections: [{ blocks: [html("&copy; &mdash; &eacute;")] }],
    });
    assert.deepEqual(embedsSymbols(latinReferences), [false, false]);
    // within the range of Inter's Latin subset, but without a glyph in it
    for (const missing of ["‰", "\u2011"]) {
      const html = await render({ sections: [{ blocks: [text(`a${missing}b`)] }] });
      assert.deepEqual(embedsSymbols(html), [true, true], missing);
    }
  });
});

suite("the symbol font in a template", () => {
  test("comes along for a symbol in the template's files, as a character or a reference", async () => {
    const inTemplate = (main: string) =>
      render(
        { template: "plain", sections: SECTIONS },
        {
          catalogue: createCatalogue([
            template({ stylesheet: "required" }, `{{ stylesheet }}${main}`),
          ]),
        },
      );
    for (const main of [
      "<p>✓</p>",
      "&#10003;",
      "&#x2713;",
      "&rarr;",
      '<style>b::after { content: "\\2713" }</style>',
    ]) {
      assert.deepEqual(embedsSymbols(await inTemplate(main)), [true, true], main);
    }
    for (const main of [
      "&amp; &lt; &#64; &#xE9; &nbsp; &copy; 2026 &mdash; &hellip; &bogus;",
      '<style>b::after { content: "\\e9" }</style>',
    ]) {
      assert.deepEqual(embedsSymbols(await inTemplate(main)), [false, false], main);
    }
  });

  test("stays out of every built-in template's own files", () => {
    for (const template of Object.values(builtinTemplates())) {
      assert.deepEqual(
        fontNeeds("", Object.values(template.files)),
        { symbols: false, missing: 0 },
        template.name,
      );
    }
  });

  test("the default design names it after the bundled faces, so it stands in only for what they lack", () => {
    for (const family of [tokens.font.family.body, tokens.font.family.mono]) {
      assert.ok(family.includes(`", "${SYMBOL_FACES[0].family}", `), family);
    }
  });
});

suite("the request names its template", () => {
  const report = { schemaVersion: 1, sections: [{ blocks: [] }] };

  test("a template name is optional", () => {
    assert.equal(validateRequest({ schemaVersion: 1, report }).valid, true);
    assert.equal(validateRequest({ schemaVersion: 1, report, template: "report" }).valid, true);
  });

  for (const template of ["../report", "Report", "", "a".repeat(65), "report/x"]) {
    test(`${JSON.stringify(template.slice(0, 20))} is no template name`, () => {
      assert.equal(validateRequest({ schemaVersion: 1, report, template }).valid, false);
    });
  }
});
