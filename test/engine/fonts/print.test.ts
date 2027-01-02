// A report printed in the operator's font by Chromium: text, tables, charts, diagrams and drawings
// take it, the PDF embeds it, and a character it lacks prints in a bundled font.
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { after, suite, test } from "node:test";
import { renderPdf, type Block, type RenderRequest } from "../../../src/engine/index.ts";
import { testEngine } from "../pdf/trap.ts";
import { fontsOf, FORMATS, inFont } from "./own.ts";
import { wearing } from "../operator-design.ts";

const engine = testEngine({});
after(() => engine.close());

/** The fonts in a PDF, each with whether its characters are in the file. */
async function embedded(pdf: Uint8Array): Promise<Record<string, boolean>> {
  const document = await PDFDocument.load(pdf, { updateMetadata: false });
  const fonts: Record<string, boolean> = {};
  for (const [, object] of document.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    const name = object.get(PDFName.of("FontName"));
    if (name === undefined) continue;
    const file = ["FontFile2", "FontFile3"].some((key) => object.has(PDFName.of(key)));
    fonts[name.toString().replace(/^\/(?:[A-Z]{6}\+)?/, "")] = file;
  }
  return fonts;
}

const blocksIn = (family: string): Block[] => [
  { type: "text", format: "markdown", content: "Regular and **bold**" },
  { type: "table", data: "d" },
  { type: "chart", chart: "bar", data: "d", category: "name", series: [{ column: "count" }] },
  { type: "diagram", format: "mermaid", content: "flowchart LR\n A[Collect] --> B[Print]" },
  {
    type: "svg",
    alt: "A drawing",
    content: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 20"><text y="15" font-family="${family}">Drawing</text></svg>`,
  },
];

const printed = (family: string, blocks: Block[], files: readonly string[]) => {
  const request: RenderRequest = {
    schemaVersion: 1,
    report: { schemaVersion: 1, title: "Fonts", sections: [{ blocks }] },
    data: [
      {
        name: "d",
        format: "csv",
        content: "name,count\nWarehouse,1\nLogistics,2\n",
        types: [{ column: "count", type: "number" }],
      },
    ],
  };
  return renderPdf(request, {
    engine,
    mermaid: engine,
    fonts: fontsOf(...files),
    ...wearing(inFont(family)),
  });
};

suite("a report in the operator's font", () => {
  for (const format of FORMATS) {
    test(`prints every block in a ${format} font and embeds it`, async () => {
      const name = format.toUpperCase();
      const files = [`boxes-regular.${format}`, `boxes-bold.${format}`];
      const fonts = await embedded(
        await printed(`Boxes ${name}`, blocksIn(`Boxes ${name}`), files),
      );
      // Chromium writes PostScript outlines as characters drawn in the PDF (Type 3), not as a file
      const file = format !== "otf";
      assert.deepEqual(fonts, { [`Boxes${name}-Regular`]: file, [`Boxes${name}-Bold`]: file });
    });
  }

  test("prints a character it lacks in a bundled font", async () => {
    const content = "Łódź ✓";
    const pdf = await printed(
      "Boxes TTF",
      [{ type: "text", format: "markdown", content }],
      ["boxes-regular.ttf", "boxes-bold.ttf"],
    );
    const fonts = Object.keys(await embedded(pdf));
    for (const name of ["BoxesTTF-Regular", "Inter-Regular", "DejaVuSans"]) {
      assert.ok(fonts.includes(name), `${name} in ${fonts.join(", ")}`);
    }
  });
});
