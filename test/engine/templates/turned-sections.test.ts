// A section on landscape pages in a portrait report, and the reverse (#46), printed: each page lies
// the way its section asks, without an empty page, and page numbers run on. turned-blocks.test.ts
// holds what the blocks know of the page, folder-problems.test.ts what an own template must do.
import assert from "node:assert/strict";
import { after, suite, test } from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  builtinTemplates,
  createCatalogue,
  renderPdf,
  type Block,
  type Catalogue,
  type RenderRequest,
  type Report,
  type Template,
  type TokenDocument,
} from "../../../src/engine/index.ts";
import { linesOf } from "../page-lines.ts";
import { testEngine } from "../pdf/trap.ts";
import { landscape, text, upright, WIDE_DESIGN, type Section } from "./turned-helpers.ts";
import { wearing } from "../operator-design.ts";

const engine = testEngine({});
after(() => engine.close());

/** An image taller than any page. */
const TALL: Block = {
  type: "svg",
  alt: "A tall bar",
  content:
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="3000" viewBox="0 0 300 3000"><rect width="300" height="3000"/></svg>',
};

/** Each page of the printed sections: L or P for the way it lies, then its lines without spaces. */
async function printed(
  sections: Section[],
  more: Partial<Report> = {},
  template = "report",
  own: { tokens?: TokenDocument; catalogue?: Catalogue } = {},
) {
  const { tokens, catalogue } = own;
  const request: RenderRequest = {
    schemaVersion: 1,
    template,
    report: { schemaVersion: 1, ...more, sections },
  };
  const pdf = await renderPdf(request, { engine, ...wearing(tokens, catalogue) });
  const document = await getDocument({ data: pdf.slice(), useSystemFonts: false }).promise;
  const ways: string[] = [];
  for (let number = 1; number <= document.numPages; number += 1) {
    const [, , width = 0, height = 0] = (await document.getPage(number)).view;
    ways.push(width > height ? "L" : "P");
  }
  return (await linesOf(pdf)).map((lines, i) => [ways[i], ...lines].join(" "));
}

suite("a turned section, printed", () => {
  test("lies on pages of its own, and page numbers run on", async () => {
    const pages = await printed([
      upright("One", text("a")),
      landscape("Two", text("b")),
      landscape("Three", text("c")),
      upright("Four", text("d")),
    ]);
    assert.deepEqual(pages, ["P One a 1/3", "L Two b Three c 2/3", "P Four d 3/3"]);
  });

  test("takes the report's title with it as the first one, also after an empty section", async () => {
    const wide = landscape("Wide", text("a"));
    for (const sections of [[wide], [{ blocks: [] }, wide, { blocks: [] }]]) {
      assert.deepEqual(await printed(sections, { title: "Report" }), ["L Report Wide a 1/1"]);
    }
  });

  test("stands upright in report-landscape, and turns in every built-in template", async () => {
    const portrait: Section = { ...upright("Two", text("b")), orientation: "portrait" };
    const pages = await printed([upright("One", text("a")), portrait], {}, "report-landscape");
    assert.deepEqual(pages, ["L One a 1/2", "P Two b 2/2"]);
    for (const template of ["sla", "invoice", "documentation"]) {
      const turned = await printed([upright("A", text("a")), landscape("B")], {}, template);
      assert.deepEqual(
        turned.map((page) => page[0]),
        ["P", "L"],
        template,
      );
    }
  });
});

test("printed, an orientation is the way the page lies, also in a design that is wide itself", async () => {
  const sections: Section[] = [
    upright("One", text("a")),
    landscape("Two", text("b")),
    { ...upright("Three", text("c")), orientation: "portrait" },
  ];
  const own = { tokens: WIDE_DESIGN };
  const pages = await printed(sections, {}, "report", own);
  assert.deepEqual(pages, ["L One a Two b 1/2", "P Three c 2/2"]);
  const turned = await printed(sections, {}, "report-landscape", own);
  assert.deepEqual(turned, ["P One a 1/3", "L Two b 2/3", "P Three c 3/3"]);
});

test("printed, a title in a header goes with a turned first section of an own template", async () => {
  const report = builtinTemplates().report ?? assert.fail();
  const page = (report.files["document.liquid"] ?? "")
    .replace("<h1", "<header><h1")
    .replace("</h1>", "</h1></header>");
  const own: Template = {
    ...report,
    name: "own",
    files: { ...report.files, "document.liquid": page },
  };
  const catalogue = createCatalogue([own]);
  const pages = await printed([landscape("A", text("a"))], { title: "Report" }, "own", {
    catalogue,
  });
  assert.deepEqual(pages, ["L Report A a 1/1"]);
});

suite("a turned section, printed, leaves no page empty", () => {
  test("with a page per section or a page break at its end", async () => {
    const sections = [
      landscape("One", text("a"), { type: "pagebreak" }),
      landscape("Two", text("b")),
      upright("Three", text("c")),
    ];
    const pages = await printed(sections, { newPagePerSection: true });
    assert.deepEqual(pages, ["L One a 1/3", "L Two b 2/3", "P Three c 3/3"]);
  });

  test("with a page break where the page turns, or alone between two turned sections", async () => {
    const break_: Block = { type: "pagebreak" };
    const turn = [
      upright("A", text("a")),
      { orientation: "landscape", blocks: [break_, text("b")] },
    ];
    assert.deepEqual(await printed(turn as Section[]), ["P A a 1/2", "L b 2/2"]);
    const alone = [
      landscape("A"),
      { blocks: [break_] },
      landscape("C"),
      { blocks: [break_] },
      upright("D"),
    ];
    assert.deepEqual(await printed(alone), ["L A 1/3", "L C 2/3", "P D 3/3"]);
  });

  test("with a cover, which keeps the template's page", async () => {
    const cover: Block = { type: "cover", title: "Part" };
    const pages = await printed([
      { orientation: "landscape", blocks: [cover, text("a")] },
      upright("Two", text("b")),
      { orientation: "landscape", blocks: [cover] },
      upright("Three", text("c")),
    ]);
    assert.deepEqual(pages, ["P Part", "L a 2/5", "P Two b 3/5", "P Part", "P Three c 5/5"]);
  });

  test("with an image as high as its page, after pages of the other height", async () => {
    const pages = await printed([
      upright("One", text("a"), TALL),
      { orientation: "landscape", blocks: [TALL] },
      upright("Two", text("b"), TALL),
    ]);
    assert.deepEqual(pages, ["P One a 1/5", "P 2/5", "L 3/5", "P Two b 4/5", "P 5/5"]);
  });
});
