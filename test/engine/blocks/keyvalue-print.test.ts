// A key-value value prints in proportional figures (#466): a value stands alone, not in a column
// of numbers, so its figures need not line up. Inter's tabular figures widened its hyphens too, and
// "INV-2026-0417" printed as "INV - 2026 - 0417".
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { textWidth } from "../../../src/engine/fonts/metrics.ts";
import { renderPdf, type RenderRequest } from "../../../src/engine/index.ts";
import { testEngine } from "../pdf/trap.ts";

const engine = testEngine({});
after(() => engine.close());

/** The size of body text in the default design, in points. */
const BODY_PT = 9.5;

const VALUE = "INV-2026-0417";

/**
 * From the start of the value's first run to the end of its last, in points. Only the runs on the
 * value's line count: Chromium on Linux splits words into runs, and a run of the page counter
 * ("1") is part of the value too.
 */
async function printedWidth(pdf: Uint8Array): Promise<number> {
  const page = await (
    await getDocument({ data: pdf.slice(), useSystemFonts: false }).promise
  ).getPage(1);
  const texts = (await page.getTextContent()).items.flatMap((item) =>
    "str" in item ? [item] : [],
  );
  const lineOf = (run: (typeof texts)[number]) => Math.round(run.transform[5] as number);
  const first = texts.find((run) => run.str.includes("INV"));
  assert.ok(first, "the value is printed");
  const runs = texts.filter(
    (run) =>
      lineOf(run) === lineOf(first) && run.str.trim() !== "" && VALUE.includes(run.str.trim()),
  );
  const start = Math.min(...runs.map((run) => run.transform[4] as number));
  const end = Math.max(...runs.map((run) => (run.transform[4] as number) + run.width));
  return end - start;
}

test("a key-value value prints at its font's proportional widths, hyphens without gaps", async () => {
  const request: RenderRequest = {
    schemaVersion: 1,
    report: {
      schemaVersion: 1,
      sections: [{ blocks: [{ type: "keyvalue", items: [{ label: "Ref", value: VALUE }] }] }],
    },
  };
  const printed = await printedWidth(await renderPdf(request, { engine }));
  const expected = textWidth(VALUE, BODY_PT, "regular");
  // kerning, which the metrics leave out, moves a word by a fraction of a point; tabular figures
  // made this value 7.5 points wider, measured at 9.5 pt
  assert.ok(Math.abs(printed - expected) < 1.5, `${String(printed)} pt, ${String(expected)} pt`);
});
