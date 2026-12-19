// Text is laid out at the widths of its font (#447): Chromium starts with font hinting off, so on
// Linux, as on macOS, a line of text is as wide as fonts/metrics.ts measures it. With hinting,
// Chromium on Linux rounds each glyph to whole pixels, so text took more room than the widths that
// size table columns and charts, and broke where they said it fits.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { DEFAULT_ROOM } from "../../../src/engine/blocks/room.ts";
import { textWidth } from "../../../src/engine/fonts/metrics.ts";
import { renderPdf, type RenderRequest } from "../../../src/engine/index.ts";
import { linesOf } from "../page-lines.ts";
import { testEngine } from "./trap.ts";

const engine = testEngine({});
after(() => engine.close());

/** The size of body text in the default design, in points. */
const BODY_PT = 9.5;

/** A word of letters and figures of different widths, which rounding to pixels widens. */
const WORD = "Minimum2026";

test("a line of text that its font's widths fit into the page's width prints on one line", async () => {
  // as many words as fill 98 % of the text width of an A4 page
  const words = [WORD];
  const width = (count: number) =>
    textWidth(Array.from({ length: count }, () => WORD).join(" "), BODY_PT, "regular");
  while (width(words.length + 1) < DEFAULT_ROOM.width * 0.98) words.push(WORD);
  const text = words.join(" ");
  const request: RenderRequest = {
    schemaVersion: 1,
    report: {
      schemaVersion: 1,
      sections: [{ blocks: [{ type: "text", format: "markdown", content: text }] }],
    },
  };
  const [lines = []] = await linesOf(await renderPdf(request, { engine }));
  assert.ok(lines.includes(words.join("")), lines.join("\n"));
});
