// The look of a template in print: what its header shows on the first page whatever its layout does there,
// that the
// colour of the headings gives way to the colour of a band around them, and that header and footer print in a
// report whose text needs none of their fonts.
import assert from "node:assert/strict";
import { cpSync } from "node:fs";
import { join } from "node:path";
import { after, before, suite, test } from "node:test";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import type { Browser } from "playwright-core";
import { renderPdf, type ChromiumEngine } from "../../../src/engine/index.ts";
import { closeChromium, startChromium } from "../../../src/engine/pdf/chromium/launch.ts";
import type { Report } from "../../../src/engine/schema/types.ts";
import { readTemplateFolder } from "../../../src/engine/templates/folder.ts";
import { colour, designOf } from "../operator-design.ts";
import { testEngine } from "../pdf/trap.ts";
import { manifest, offered } from "./look-helpers.ts";
import { linesOf } from "../page-lines.ts";
import { lettersOf } from "./margins.ts";

const COMPANY = new URL("../../../examples/templates/company", import.meta.url).pathname;
const COVER = { type: "cover", title: "Quarter", subtitle: "Numbers" } as const;
const TABLE = { type: "text", format: "markdown", content: "| Head |\n| --- |\n| cell |" } as const;

const report = (...blocks: Report["sections"][number]["blocks"]): Report => ({
  schemaVersion: 1,
  title: "Service levels",
  newPagePerSection: true,
  sections: [
    { title: "One", blocks },
    { title: "Two", blocks: [TABLE] },
  ],
});

/** The names of a PDF's fonts without their subset prefix, each once. */
async function fontsOf(pdf: Uint8Array): Promise<string[]> {
  const names = new Set<string>();
  for (const [, object] of (await PDFDocument.load(pdf)).context.enumerateIndirectObjects()) {
    const name = object instanceof PDFDict ? object.get(PDFName.of("BaseFont")) : undefined;
    if (name instanceof PDFName) names.add(name.decodeText().replace(/^[A-Z]{6}\+/, ""));
  }
  return [...names].sort();
}

let engine: ChromiumEngine;
let browser: Browser;
before(async () => {
  engine = testEngine();
  browser = await startChromium();
});
after(async () => {
  await engine.close();
  await closeChromium(browser);
});

suite("a header with its logo at the left", () => {
  const header = { logo: "left", text: "Internal" };
  const blank = `@page :first { @top-left { content: none } }`;

  /** The highest line of each page of `printed` in the template `name`. */
  async function headersOf(name: string, printed: Report, t: Parameters<typeof offered>[0]) {
    const { dir } = await offered(t, {
      left: { "template.json": manifest({ extends: "company", header }) },
      blank: { "template.json": manifest({ header }), "layout.css": blank },
    });
    cpSync(COMPANY, join(dir, "company"), { recursive: true });
    const { catalogue, broken } = await readTemplateFolder(dir);
    assert.deepEqual(broken, []);
    const request = { schemaVersion: 1, template: name, report: printed } as const;
    const pdf = await renderPdf(request, { engine, catalogue });
    return (await linesOf(pdf)).map(([first = ""]) => first);
  }

  const beside = lettersOf("Internal Service levels");
  for (const name of ["left", "blank"]) {
    test(`${name}: its text stands on a first page without a cover`, async (t) => {
      assert.deepEqual(await headersOf(name, report(TABLE), t), ["Internal", beside]);
    });
    test(`${name}: a cover stays without it`, async (t) => {
      const [cover, ...others] = await headersOf(name, report(COVER, TABLE), t);
      assert.doesNotMatch(cover ?? "", /Internal/);
      assert.deepEqual(others, [beside, beside]);
    });
  }
});

// Chromium loads a font for an element that needs it; the margin boxes alone come too late for it
suite("a report of headings alone", () => {
  const headings: Report = {
    schemaVersion: 1,
    title: "Service levels",
    newPagePerSection: true,
    sections: [{ title: "One" }, { title: "Two" }].map(({ title }) => ({
      title,
      blocks: [{ type: "heading", level: 2, text: "Head" }],
    })),
  };

  /** The lines of each page of `headings` in the template `name`, and the fonts its PDF names. */
  async function printed(name: string) {
    const { catalogue } = await readTemplateFolder(join(COMPANY, ".."));
    const request = { schemaVersion: 1, template: name, report: headings } as const;
    const pdf = await renderPdf(request, { engine, catalogue });
    return { lines: await linesOf(pdf), fonts: await fontsOf(pdf) };
  }

  for (const [name, foot] of [
    ["report", ""],
    ["company", "ExampleCompanyLtd"],
  ] as const) {
    test(`${name}: each page has its number and its footer, in a bundled font`, async () => {
      const { lines, fonts } = await printed(name);
      assert.equal(lines.length, 2);
      for (const [page, on] of lines.entries()) {
        const last = lettersOf(on.at(-1) ?? "");
        assert.ok(last.startsWith(foot) && last.endsWith(`${String(page + 1)}/2`), last);
      }
      assert.deepEqual(fonts, ["Inter-Bold", "Inter-Regular"]);
    });
  }
});

const GREEN = [0, 255, 0];
const WHITE = [255, 255, 255];
const text = { heading: colour(0, 1, 0) };
const design = JSON.stringify(designOf({ color: { text } }));
const PLACES = [".ps-cover-title", ".ps-text thead th", ".ps-section-title"];

interface Printed {
  readonly places?: string[];
  readonly block?: Report["sections"][number]["blocks"][number];
  /** The design.json, `design` where it is left out. */
  readonly colours?: string;
}

/** The channels of the colours at `places` in a template with these `rules` over the built-in `base`. */
async function coloursOf(
  rules: string,
  base: string,
  t: Parameters<typeof offered>[0],
  { places = PLACES, block = TABLE, colours: file = design }: Printed = {},
) {
  const own = { "design.json": file, "layout.css": rules };
  const { print } = await offered(t, {
    band: { ...own, "template.json": manifest({ extends: base }) },
  });
  const page = await browser.newPage();
  await page.setContent(await print("band", report(COVER, block)));
  const colours = await page.evaluate(
    (each) =>
      each.map((place) => {
        const found = document.querySelector(place);
        const color = found === null ? "" : getComputedStyle(found).color;
        return (color.match(/\d+/g) ?? []).map(Number);
      }),
    places,
  );
  await page.close();
  return colours;
}

suite("the quiet headings of a table", () => {
  const row = (cell: string) => `<tr><th>head</th><td>${cell}</td></tr>`;
  const table = (cell: string) =>
    ({
      type: "text",
      format: "html",
      content: `<table><thead>${row(cell)}</thead><tbody>${row("x")}</tbody><tfoot>${row("x")}</tfoot></table>`,
    }) as const;
  const CELLS = ["thead", "tbody", "tfoot"].flatMap((part) => [`${part} th`, `${part} td`]);
  const QUIET = [0, 0, 255];
  const TEXT = [255, 0, 0];
  const plain = JSON.stringify(
    designOf({ color: { text: { muted: colour(0, 0, 1), default: colour(1, 0, 0) } } }),
  );

  test("each heading of a table is muted, no plain cell is", async (t) => {
    const printed = { places: CELLS, block: table("x"), colours: plain };
    const colours = await coloursOf("td { margin: 0 }", "invoice", t, printed);
    assert.deepEqual(colours, [QUIET, TEXT, QUIET, TEXT, QUIET, TEXT]);
  });

  test("a band wins beside an empty cell, and over the headings' own colour", async (t) => {
    const rules = ".ps-text thead tr { color: var(--ps-color-text-on-accent) }";
    const empty = { places: ["thead th"], block: table(""), colours: plain };
    assert.deepEqual(await coloursOf(rules, "invoice", t, empty), [WHITE]);
    const filled = { places: ["thead th", "thead td"], block: table("x") };
    assert.deepEqual(await coloursOf(rules, "invoice", t, filled), [WHITE, WHITE]);
  });
});

suite("the colour of the headings", () => {
  for (const base of ["report", "sla"]) {
    test(`${base}: every heading takes it`, async (t) => {
      assert.deepEqual(await coloursOf("td { margin: 0 }", base, t), [GREEN, GREEN, GREEN]);
    });
    test(`${base}: a band around a cover's title or a table's headings wins over it`, async (t) => {
      const band = "{ background: var(--ps-color-accent); color: var(--ps-color-text-on-accent) }";
      const rules = `.ps-cover-head ${band}\n.ps-text thead tr ${band}`;
      assert.deepEqual(await coloursOf(rules, base, t), [WHITE, WHITE, GREEN]);
      const group = `.ps-cover-head ${band}\nthead ${band}`;
      assert.deepEqual(await coloursOf(group, base, t), [WHITE, WHITE, GREEN]);
    });
  }
});
