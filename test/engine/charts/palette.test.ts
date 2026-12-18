// The default chart colours stay apart for the readers of a PDF: with normal colour vision, with
// each common colour vision deficiency and in greyscale print. Past the last colour, a series is
// told apart by its marker and its line's dash.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { chartTheme, seriesColour, seriesMark } from "../../../src/engine/charts/theme.ts";
import { CHART_LIMITS } from "../../../src/engine/charts/limits.ts";
import { tokens } from "../../../src/engine/tokens/generated/default.ts";
import { difference, VISIONS, type Vision } from "./colour-vision.ts";
import { render } from "./fixtures.ts";
import { elements } from "./svg-tree.ts";

const theme = chartTheme(tokens);

/**
 * The least CIEDE2000 between any two default colours, per vision. About 10 reads as clearly
 * different. Greyscale keeps only lightness: eight colours between a white and a dark page leave
 * steps of about 4.5, so greyscale print leans on the markers too.
 */
const LEAST: Record<Vision, number> = {
  normal: 15,
  protanopia: 12,
  deuteranopia: 9,
  tritanopia: 10,
  greyscale: 4,
};

// the measures of the default colours, from this test's helper (2026-12): normal 17.5,
// protanopia 13.0, deuteranopia 9.2, tritanopia 11.2, greyscale 4.6

suite("default chart colours", () => {
  for (const vision of VISIONS) {
    test(`stay apart in ${vision}`, () => {
      const colours = theme.series;
      for (const [i, a] of colours.entries()) {
        for (const b of colours.slice(i + 1)) {
          const d = difference(a, b, vision);
          assert.ok(d >= LEAST[vision], `${a} and ${b}: ${d.toFixed(1)}`);
        }
      }
    });
  }

  test("no two series of a chart share colour, marker and dash, up to the most series", () => {
    const looks = Array.from({ length: CHART_LIMITS.series }, (_, i) => {
      const { symbol, round } = seriesMark(theme, i);
      return `${seriesColour(theme, i)} ${symbol} ${String(round)}`;
    });
    assert.equal(new Set(looks).size, looks.length);
    // and in the legend, which shows colour and marker only
    assert.equal(
      new Set(looks.map((look) => look.split(" ").slice(0, 2).join(" "))).size,
      looks.length,
    );
  });

  test("a line of a later round of colours is dashed, then dotted", async () => {
    const series = Array.from({ length: 2 * theme.series.length + 1 }, (_, i) => ({
      name: `s${String(i)}`,
      values: [i, i + 1],
    }));
    const svg = await render({ type: "line", categories: ["a", "b"], series });
    const first = theme.series[0] ?? "";
    const dashes = elements(svg)
      .filter(({ attrs }) => attrs.stroke === first && attrs.fill === "none")
      .map(({ attrs }) => attrs["stroke-dasharray"] ?? "solid");
    assert.equal(new Set(dashes).size, 3, dashes.join(" | "));
  });
});
