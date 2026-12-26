// The links of a Mermaid diagram, drawn in Chromium: an image in a PDF has none, so one in a label
// prints its text with a warning, and one of a whole element fails the block.
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderDiagramBlock, type RenderWarning } from "../../../src/engine/index.ts";
import { drawing, failsWith, svgOf } from "./drawing.ts";

const diagrams = drawing();

/** The SVG of a source, with the warnings its block gave. */
async function drawnWithWarnings(content: string) {
  const warnings: RenderWarning[] = [];
  const image = await renderDiagramBlock(
    diagrams.engine,
    { type: "diagram", format: "mermaid", content },
    {
      warn: (given) => {
        warnings.push(given);
      },
    },
  );
  return { svg: svgOf(image), warnings };
}

test("a click that links an element fails the block: a diagram holds no link", async () => {
  for (const source of [
    'flowchart TD\n  A --> B\n  click A "javascript:alert(1)"',
    'flowchart TD\n  A --> B\n  click A href "data:text/html,x"',
    'flowchart TD\n  A --> B\n  click B href "https://example.com"',
    'flowchart TD\n  A --> B\n  click B "/page"',
    'classDiagram\n  class A\n  link A "https://example.com"',
    'stateDiagram-v2\n  a --> b\n  click a href "https://example.com"',
    'gantt\n  dateFormat YYYY-MM-DD\n  T :a, 2026-01-01, 3d\n  click a href "https://example.com"',
  ]) {
    await failsWith(diagrams.draw(source), "diagram-content");
  }
});

test("a link in a label prints its text and warns that the address is left out", async () => {
  for (const address of ["https://example.com/p", "/example.com", "javascript:example.com"]) {
    const link = `\`see [the page](${address}) now\``;
    for (const source of [
      `flowchart TD\n  A["${link}"]`,
      `flowchart TD\n  A -->|"${link}"| B`,
      `flowchart TD\n  A["see <a href='${address}'>the page</a> now"]`,
      `mindmap\n  root["${link}"]`,
      `erDiagram\n  A ||--o{ B : "${link}"`,
      `block-beta\n  a["${link}"]`,
    ]) {
      const { svg, warnings } = await drawnWithWarnings(source);
      assert.doesNotMatch(svg, /example\.com|<a[\s>]|underline/, source);
      assert.match(svg.replace(/<[^>]*>/g, ""), /see\s*the page\s*now/, source);
      assert.deepEqual(
        warnings.map(({ code, path }) => [code, path]),
        [["diagram-content-dropped", "/content"]],
        source,
      );
      assert.doesNotMatch(warnings[0]?.message ?? "", /example\.com/);
    }
  }
});

test("an image address Mermaid refuses fails the block, unlike a link's", async () => {
  const source = 'flowchart TD\n  A@{ img: "javascript:alert(1)", label: "x" } --> B';
  await failsWith(diagrams.draw(source), "diagram-content");
});

test("a diagram without a link warns of nothing", async () => {
  const { warnings } = await drawnWithWarnings("flowchart TD\n  A[https://example.com] --> B");
  assert.deepEqual(warnings, []);
});

test("a menu link, which shows only on a click, is left out", async () => {
  for (const source of [
    "sequenceDiagram\n  link A: Page @ https://example.com\n  A->>B: Hello",
    'C4Context\n  Person(a, "Customer", $link="https://example.com")',
  ]) {
    assert.doesNotMatch(svgOf(await diagrams.draw(source)), /example\.com|<a[\s>]/);
  }
});
