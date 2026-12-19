// Text prints at the widths of its font (#447): Chromium starts with font hinting off, so on Linux,
// as on macOS, a word is as wide as fonts/metrics.ts measures it. With hinting, Chromium on Linux
// rounds each glyph to whole pixels, and text printed wider than the widths that size table
// columns and charts.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { renderPdf, type RenderRequest } from "../../../src/engine/index.ts";
import { textWidth } from "../../../src/engine/fonts/metrics.ts";
import { testEngine } from "./trap.ts";

const engine = testEngine({});
after(() => engine.close());

/** One word of letters and figures of different widths, which rounding to pixels would widen. */
const WORD = "Minimum2026-01quarterlyWidthsilliterate0123456789";

/** The size of body text in the default design, in points. */
const BODY_PT = 9.5;

test("a word prints as wide as its font's widths say", async () => {
  const request: RenderRequest = {
    schemaVersion: 1,
    report: {
      schemaVersion: 1,
      sections: [{ blocks: [{ type: "text", format: "markdown", content: WORD }] }],
    },
  };
  const pdf = await renderPdf(request, { engine });
  const page = await (
    await getDocument({ data: pdf.slice(), useSystemFonts: false }).promise
  ).getPage(1);
  const items = (await page.getTextContent()).items.filter(
    (item) => "str" in item && WORD.includes(item.str) && item.str !== "",
  );
  const printed = items.reduce((sum, item) => sum + ("width" in item ? item.width : 0), 0);
  const expected = textWidth(WORD, BODY_PT, "regular");
  // kerning, which the metrics leave out, moves a word by a fraction of a point
  assert.ok(
    Math.abs(printed - expected) / expected < 0.01,
    `${String(printed)} pt, ${String(expected)} pt`,
  );
});
