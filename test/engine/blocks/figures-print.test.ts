// Text that stands alone prints in proportional figures: a key-value value (#466) and a key
// figure's value. Only figures in a column of numbers need to line up (blocks.css). Inter's
// tabular figures widen a hyphen to a digit's width, so "INV-2026-0417" printed as
// "INV - 2026 - 0417", and a negative key figure as "- 1,234.5".
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { textWidth } from "../../../src/engine/fonts/metrics.ts";
import { renderPdf, type Block, type RenderRequest } from "../../../src/engine/index.ts";
import { testEngine } from "../pdf/trap.ts";

const engine = testEngine({});
after(() => engine.close());

/** The sizes of body text and of a key figure's value in points (tokens/default.ts). */
const BODY_PT = 9.5;
const KPI_PT = 17;

/**
 * From the start of `value`'s first run to the end of its last, in points. Only the runs on the
 * value's line count: Chromium on Linux splits words into runs, and a run of the page counter
 * ("1") can be part of the value too.
 */
async function printedWidth(block: Block, value: string): Promise<number> {
  const request: RenderRequest = {
    schemaVersion: 1,
    report: { schemaVersion: 1, sections: [{ blocks: [block] }] },
  };
  const pdf = await renderPdf(request, { engine });
  const document = await getDocument({ data: pdf.slice(), useSystemFonts: false }).promise;
  const texts = (await (await document.getPage(1)).getTextContent()).items.flatMap((item) =>
    "str" in item && item.str.trim() !== "" ? [item] : [],
  );
  const lineOf = (run: (typeof texts)[number]) => Math.round(run.transform[5] as number);
  const first = texts.find((run) => value.startsWith(run.str.trim()));
  assert.ok(first, `${value} is printed`);
  const runs = texts.filter(
    (run) => lineOf(run) === lineOf(first) && value.includes(run.str.trim()),
  );
  const start = Math.min(...runs.map((run) => run.transform[4] as number));
  const end = Math.max(...runs.map((run) => (run.transform[4] as number) + run.width));
  return end - start;
}

/** Kerning, which the metrics leave out, moves a word by a fraction of a point. */
const KERNING_PT = 1.5;

test("a key-value value prints at its font's proportional widths, hyphens without gaps", async () => {
  const value = "INV-2026-0417";
  const printed = await printedWidth({ type: "keyvalue", items: [{ label: "Ref", value }] }, value);
  const expected = textWidth(value, BODY_PT, "regular");
  // in tabular figures, it printed 7.5 points wider
  assert.ok(
    Math.abs(printed - expected) < KERNING_PT,
    `${String(printed)} pt, ${String(expected)} pt`,
  );
});

test("a negative key figure prints at its font's proportional widths, its sign without a gap", async () => {
  const block: Block = { type: "kpi", label: "Change", value: -1234.5 };
  const printed = await printedWidth(block, "-1,234.5");
  const expected = textWidth("-1,234.5", KPI_PT, "bold");
  // in tabular figures, it printed 4.7 points wider
  assert.ok(
    Math.abs(printed - expected) < KERNING_PT,
    `${String(printed)} pt, ${String(expected)} pt`,
  );
});
