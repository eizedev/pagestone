// Every kind of diagram Mermaid draws, and that the same diagram gives the same image (#438):
// Mermaid draws a gantt chart's line at today's date, which the drawing page leaves out.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { diagramTheme } from "../../../src/engine/diagram/theme.ts";
import { drawing, svgOf } from "./drawing.ts";
import { GANTT_TODAY, KINDS } from "./kinds.ts";

const { draw } = drawing();

suite("every kind of diagram", () => {
  for (const [kind, source] of Object.entries(KINDS)) {
    test(`${kind}: draws without HTML, the same image each time`, async () => {
      const image = await draw(source);
      assert.match(svgOf(image), /^<svg /);
      assert.doesNotMatch(svgOf(image), /<foreignObject/i);
      assert.equal(await draw(source), image);
    });
  }

  test("a gantt chart draws its line at today's date only where it asks for it", async () => {
    assert.doesNotMatch(svgOf(await draw(GANTT_TODAY)), /class="today"/);
    for (const statement of ["todayMarker opacity:1", "TODAYMARKER opacity:1"]) {
      // the statement on the line after `gantt`
      const [kind, ...lines] = GANTT_TODAY.split("\n");
      const asked = [kind, `  ${statement}`, ...lines].join("\n");
      assert.match(svgOf(await draw(asked)), /class="today"/);
    }
  });

  test("a pie and an xychart take the series colours, whatever their own directive says", async () => {
    const { slices, series, page } = diagramTheme();
    const pie = 'pie\n  "One" : 40\n  "Two" : 35\n  "Three" : 25';
    const plots = "xychart-beta\n  x-axis [a, b]\n  bar [1, 2]\n  line [2, 1]";
    const own = { pie1: page, pieOpacity: "0", xyChart: { plotColorPalette: page } };
    const init = `%%{init: ${JSON.stringify({ themeVariables: own })}}%%\n`;
    for (const [source, colours] of [
      [pie, slices.slice(0, 3)],
      [plots, series.slice(0, 2)],
    ] as const) {
      const svg = svgOf(await draw(source));
      // each slice and its square of the legend, each bar and line
      for (const colour of colours) assert.ok(svg.includes(colour), colour);
      assert.equal(svgOf(await draw(`${init}${source}`)), svg);
    }
  });

  test("a journey writes its sections and tasks in the design's text colour", async () => {
    const svg = svgOf(await draw(KINDS.journey ?? ""));
    for (const label of ["Work", "Write"]) {
      const text = new RegExp(`<text [^>]*fill="([^"]+)"[^>]*>${label}<`).exec(svg);
      assert.equal(text?.[1], diagramTheme().text, label);
    }
  });
});
