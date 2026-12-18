// Every kind of diagram Mermaid draws, and that the same diagram gives the same image (#438):
// Mermaid draws parts at random and at today's date, which the drawing page holds fixed.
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

  test("an architecture diagram's icons take fixed ids", async () => {
    const svg = svgOf(await draw(KINDS.architecture ?? ""));
    assert.doesNotMatch(svg, /IconifyId/);
    assert.match(svg, /id="icon-\d+"/);
  });

  test("a journey writes its sections and tasks in the design's text colour", async () => {
    const svg = svgOf(await draw(KINDS.journey ?? ""));
    assert.match(svg, />Write</);
    // the rule's colour, as the browser writes it into the style: the design's text colour
    const fill = /text\.journey-section,#diagram text\.task\{fill:\w+\((\d+), (\d+), (\d+)\)/.exec(
      svg,
    );
    const design = diagramTheme().text.match(/[\da-f]{2}/gi) ?? [];
    assert.deepEqual(
      fill?.slice(1).map(Number),
      design.map((hex) => parseInt(hex, 16)),
    );
  });
});
