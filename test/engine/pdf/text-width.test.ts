// Text is laid out at the widths of its font (#447): Chromium starts with font hinting off, so on
// Linux, as on macOS, a line of text is as wide as fonts/metrics.ts measures it. With hinting,
// Chromium on Linux rounded the glyphs of bold text to whole pixels, so it took more room than the
// widths that size table columns and charts, and broke where they said it fits.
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

/** How much of the page's width the line fills. */
const FILL = 0.99;

/** The text's characters after the first word, one at a time: a space, then the word again. */
const next = (i: number) => ` ${WORD}`[i % (WORD.length + 1)] ?? "";

for (const weight of ["regular", "bold"] as const) {
  test(`a ${weight} line of text that its font's widths fit into the page's width prints on one line`, async () => {
    // words, the last one cut, that fill the text width of an A4 page all but a little
    let text = WORD;
    const fill = DEFAULT_ROOM.width * FILL;
    for (let i = 0; textWidth(`${text}${next(i)}`, BODY_PT, weight) < fill; i++) {
      text += next(i);
    }
    // a strong text in Markdown may not end with a space
    text = text.trimEnd();
    const content = weight === "bold" ? `**${text}**` : text;
    const request: RenderRequest = {
      schemaVersion: 1,
      report: {
        schemaVersion: 1,
        sections: [{ blocks: [{ type: "text", format: "markdown", content }] }],
      },
    };
    const [lines = []] = await linesOf(await renderPdf(request, { engine }));
    // linesOf joins a line's runs without their spaces
    assert.ok(lines.includes(text.replaceAll(" ", "")), lines.join("\n"));
  });
}
