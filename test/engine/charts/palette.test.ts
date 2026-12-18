// The default chart colours stay apart for the readers of a PDF: with normal colour vision, with
// each common colour vision deficiency and in greyscale print. Past the last colour, a series is
// told apart by its marker and its line's dash.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { chartTheme, seriesColour, seriesMark } from "../../../src/engine/charts/theme.ts";
import { CHART_LIMITS } from "../../../src/engine/charts/limits.ts";
import { tokens } from "../../../src/engine/tokens/generated/default.ts";
import { ciede2000, difference, VISIONS, type Vision } from "./colour-vision.ts";
import { render } from "./fixtures.ts";
import { elements } from "./svg-tree.ts";

const theme = chartTheme(tokens);

/** `n` different hex colours, for a design with more or fewer colours than the default one. */
const colours = (n: number) =>
  Array.from({ length: n }, (_, i) => `#${(i + 1).toString(16).padStart(6, "0")}`);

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

  test("CIEDE2000 gives the published values", () => {
    // pairs 1 to 3 of the test data of Sharma, Wu and Dalal (2005)
    const pairs: [[number, number, number], [number, number, number], number][] = [
      [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
      [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
      [[50, 2.8361, -74.02], [50, 0, -82.7485], 3.4412],
    ];
    for (const [a, b, expected] of pairs) assert.ok(Math.abs(ciede2000(a, b) - expected) < 1e-4);
  });
});

suite("series past their colour", () => {
  test("series that share a colour differ in marker, up to the most series, with six colours or more", () => {
    for (let count = 6; count <= CHART_LIMITS.series; count += 1) {
      const design = { ...theme, series: theme.series.slice(0, 1).concat(colours(count - 1)) };
      // the legend shows colour and marker only
      const looks = Array.from({ length: CHART_LIMITS.series }, (_, i) => {
        return `${seriesColour(design, i)} ${seriesMark(design, i).symbol}`;
      });
      assert.equal(new Set(looks).size, looks.length, `${String(count)} colours`);
    }
  });

  test("the legend shows each line's marker, and each bar's swatch", async () => {
    const series = Array.from({ length: 4 }, (_, i) => ({ name: `s${String(i)}`, values: [i, i] }));
    /** The path commands of every shape filled with `colour`: points and legend icon alike. */
    const shapes = (svg: string, colour: string) =>
      elements(svg)
        .filter(({ attrs }) => attrs.fill === colour)
        .map(({ attrs }) => (attrs.d ?? "").replace(/[^a-zA-Z]/g, ""));
    const lines = await render({ type: "line", categories: ["a", "b"], series });
    const bars = await render({ type: "bar", categories: ["a", "b"], series });
    const marks = theme.series.slice(0, 4).map((colour) => {
      const drawn = shapes(lines, colour);
      // two points and the legend icon, all of one shape
      assert.equal(drawn.length, 3, colour);
      assert.equal(new Set(drawn).size, 1, colour);
      // two bars and the legend swatch, all rectangles
      assert.equal(new Set(shapes(bars, colour)).size, 1, colour);
      return drawn[0];
    });
    assert.equal(new Set(marks).size, 4, marks.join(" | "));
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
