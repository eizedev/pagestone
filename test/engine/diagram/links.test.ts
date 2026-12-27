// The links of a Mermaid diagram, drawn in Chromium: an image in a PDF has none, so one in a label
// prints its text and one of an element the element, with a warning.
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderDiagramBlock, type RenderWarning } from "../../../src/engine/index.ts";
import { drawing, failsWith, svgOf } from "./drawing.ts";
import { KINDS } from "./kinds.ts";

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

const WARNED = [["diagram-content-dropped", "/content"]];
const codesAt = (warnings: readonly RenderWarning[]) =>
  warnings.map(({ code, path }) => [code, path]);

test("a click prints its element without the link, and the block warns once", async () => {
  for (const address of ["https://example.com/p", "/example.com", "javascript:example.com"]) {
    for (const source of [
      `flowchart TD\n  A[Order] --> B\n  click A "${address}"\n  click B href "${address}" "tip"`,
      `flowchart TD\n  subgraph S\n  A[Order]\n  end\n  click S "${address}"`,
      `classDiagram\n  class Order\n  link Order "${address}"`,
      `stateDiagram-v2\n  Order --> b\n  click Order href "${address}"`,
      `gantt\n  dateFormat YYYY-MM-DD\n  Order :a, 2026-01-01, 3d\n  click a href "${address}"`,
    ]) {
      const { svg, warnings } = await drawnWithWarnings(source);
      assert.doesNotMatch(svg, /example\.com|<a[\s>]/, source);
      assert.match(svg, />Order</, source);
      assert.match(svg, /<(rect|path) /, source);
      assert.deepEqual(codesAt(warnings), WARNED, source);
    }
  }
});

test("a click that calls a script, a menu link and a link of C4 are left out with the warning", async () => {
  for (const source of [
    "flowchart TD\n  A --> B\n  click A call example.com()",
    'flowchart TD\n  A --> B\n  click A call example.com()\n  mermaid s["Share"] {\n  pie\n  "a" : 1\n  }',
    "sequenceDiagram\n  link A: Page @ https://example.com\n  A->>B: Hello",
    'sequenceDiagram\n  links A: {"Page": "https://example.com"}\n  A->>B: Hello',
    'C4Context\n  Person(a, "Customer", $link="https://example.com")',
  ]) {
    const { svg, warnings } = await drawnWithWarnings(source);
    assert.doesNotMatch(svg, /example\.com|<a[\s>]/, source);
    assert.deepEqual(codesAt(warnings), WARNED, source);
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
      `flowchart TD\n  A["see <a href='${address}' title='tip'>the page</a> now"]`,
      `flowchart TD\n  A["${link}"]\n  click A "${address}"`,
      // these name their elements by the source of the label
      `pie\n  "${link}" : 40\n  "b" : 60`,
      `quadrantChart\n  "${link}": [0.3, 0.6]`,
      `treemap-beta\n"${link}": 10\n"b": 20`,
      `sankey-beta\n"${link}",b,3`,
      `usecase-beta\n  User --> a["${link}"]`,
      `flowchart LR\n  mermaid s {\n  flowchart TD\n  A["${link}"] --> B\n  click A "${address}"\n  }\n  click s "${address}"`,
      `flowchart LR\n  mermaid s["${link}"] {\n  pie\n  "a" : 1\n  }`,
    ]) {
      const { svg, warnings } = await drawnWithWarnings(source);
      assert.doesNotMatch(svg, /example\.com|<a[\s>]|underline/, source);
      assert.match(svg.replace(/<[^>]*>/g, ""), /see\s*the page\s*now/, source);
      // a group inside a text does not draw
      assert.doesNotMatch(svg, /<text[^>]*>(?:(?!<\/text>).)*<g>/s, source);
      assert.deepEqual(codesAt(warnings), WARNED, source);
      assert.doesNotMatch(warnings[0]?.message ?? "", /example\.com/);
    }
  }
});

test("an image address Mermaid refuses fails the block, unlike a link's", async () => {
  const source = 'flowchart TD\n  A@{ img: "javascript:alert(1)", label: "x" } --> B';
  await failsWith(diagrams.draw(source), "diagram-content");
});

test("a link of C4 warns by its place too, and no other argument does", async () => {
  // each statement with every argument before the link
  const statements = {
    Person: ["a", "Customer", "text", "sprite", "tag"],
    SystemDb_Ext: ["a", "Customer", "text", "sprite", "tag"],
    Enterprise_Boundary: ["a", "Customer", "tag"],
    Node_L: ["a", "Customer", "type", "text", "sprite", "tag"],
    BiRel: ["p", "q", "Customer", "tech", "text", "sprite", "tag"],
    Rel_Up: ["p", "q", "Customer", "tech", "text", "sprite", "tag"],
    Container: ["a", "Customer", "tech", "text", "sprite", "tag"],
    ComponentQueue: ["a", "Customer", "tech", "text", "sprite", "tag"],
    Boundary: ["a", "Customer", "type", "tag"],
    System_Boundary: ["a", "Customer", "tag"],
    Deployment_Node: ["a", "Customer", "type", "text", "sprite", "tag"],
    Rel: ["p", "q", "Customer", "tech", "text", "sprite", "tag"],
    RelIndex: ["1", "p", "q", "Customer", "tech", "text", "sprite", "tag"],
  };
  for (const [macro, before] of Object.entries(statements)) {
    const source = (args: string[]) => {
      const body = /Boundary|Node/.test(macro) ? ' {\n  System(in, "In")\n  }' : "";
      const written = `${macro}(${args.map((arg) => `"${arg}"`).join(", ")})${body}`;
      return `C4Context\n  Person(p, "P")\n  Person(q, "Q")\n  ${written}`;
    };
    const plain = await drawnWithWarnings(source(before));
    assert.deepEqual(plain.warnings, [], macro);
    const linked = await drawnWithWarnings(source([...before, "https://example.com"]));
    assert.deepEqual(codesAt(linked.warnings), WARNED, macro);
    assert.equal(linked.svg, plain.svg, macro);
  }
});

test("a link to a relative address that is a whole label warns too", async () => {
  for (const link of ["<a href='/example.com'>Order</a>", "`[Order](/example.com)`"]) {
    for (const source of [
      `quadrantChart\n  x-axis "${link}" --> b\n  A: [0.3, 0.6]`,
      `quadrantChart\n  "${link}": [0.3, 0.6]`,
      `xychart-beta\n  title "${link}"\n  bar [1, 2]`,
      `xychart-beta\n  x-axis ["${link}", b]\n  bar [1, 2]`,
      `wardley-beta\n  component "${link}" [0.7, 0.6]`,
      ...(link.startsWith("<")
        ? [`gantt\n  dateFormat YYYY-MM-DD\n  ${link} :a, 2026-01-01, 3d`, `gantt\n  title ${link}`]
        : []),
    ]) {
      const { svg, warnings } = await drawnWithWarnings(source);
      assert.doesNotMatch(svg, /example\.com/, source);
      assert.match(svg, />Order</, source);
      assert.deepEqual(codesAt(warnings), WARNED, source);
    }
  }
});

test("a dropped link warns however it is written, and when its address prints elsewhere", async () => {
  for (const source of [
    // the title in the front matter
    ...["quadrantChart\n  A: [0.3, 0.6]", "xychart-beta\n  bar [1, 2]"].map(
      (chart) => `---\ntitle: "<a href='/example.com'>Order</a>"\n---\n${chart}`,
    ),
    `quadrantChart\n  title <A HREF='/example.com'>Order</A>\n  A: [0.3, 0.6]`,
    `quadrantChart\n  title <a title='a>b' href='/example.com'>Order</a>\n  A: [0.3, 0.6]`,
    'quadrantChart\n  "`[Order]( /example.com )`": [0.3, 0.6]',
    "quadrantChart\n  title <a href='/new'>Order</a>\n  see /new/list: [0.3, 0.6]",
    // line endings of Windows, and a comment before the front matter
    `---\r\ntitle: "<a href='/example.com'>Order</a>"\r\n---\r\nquadrantChart\r\n  A: [0.3, 0.6]`,
    `%% x\n---\n"title": "<a href='/example.com'>Order</a>"\n---\nquadrantChart\n  A: [0.3, 0.6]`,
    // the alternative text does not print
    `quadrantChart\n  accDescr: <a href='/x'>Order</a>\n  title <a href='/x'>Order</a>\n  A: [0.3, 0.6]`,
    // an address in angle brackets
    'quadrantChart\n  "`[Order](</example.com>)`": [0.3, 0.6]',
  ]) {
    const { svg, warnings } = await drawnWithWarnings(source);
    assert.doesNotMatch(svg, /example\.com/i, source);
    assert.match(svg, />Order</, source);
    assert.deepEqual(codesAt(warnings), WARNED, source);
  }
});

test("a dropped link whose text holds brackets or an entity warns", async () => {
  for (const source of [
    'quadrantChart\n  "`[Order [v2]](/example.com)`": [0.3, 0.6]',
    "quadrantChart\n  title <a href='/example.com'>Net&nbsp;total</a>\n  A: [0.3, 0.6]",
  ]) {
    const { svg, warnings } = await drawnWithWarnings(source);
    assert.doesNotMatch(svg, /example\.com/, source);
    assert.deepEqual(codesAt(warnings), WARNED, source);
  }
});

test("a link that prints as written, or stands in a comment, warns of nothing", async () => {
  const long = `https://example.com/${"path/".repeat(30)}`;
  for (const source of [
    'flowchart TD\n  A["[Order](/example.com)"]',
    `flowchart TD\n  A["[Order](${long}) and more"]`,
    "sequenceDiagram\n  %% <a href='/example.com'>x</a>\n  A->>B: [Order](/example.com)",
    `gitGraph\n  commit id: "<a href='#example.com'>Order</a>"`,
    'json\n{"order": "[Order](/example.com)"}',
    "yaml\n# [Order](/example.com)\norder: 1",
    // a comment in the front matter, and a member of a class that reads like a link
    "---\ntitle: Orders\n# [Order](https://example.com)\n---\nflowchart LR\n  A[Order]",
    "classDiagram\n  class A {\n    +handlers[name](List~int~ a)\n  }",
    // named arguments of C4 at the place of its link
    'C4Context\n  Person(a, "A", $bgColor="red", $fontColor="white", $borderColor="red", $legendText="t")',
    'C4Context\n  Person(a, "A")\n  Person(b, "B")\n  Rel(a, b, "uses", $techn="a", $descr="b", $textColor="red", $lineColor="red", $tags="x")',
    // a link without a text shows nothing to lose
    'quadrantChart\n  "`A[](/example.com)`": [0.3, 0.6]',
    // the label does not print at all: a cell too small for it, a section without tasks
    'treemap-beta\n"Big": 1000\n"See [Order](https://example.com)": 1',
    "gantt\n  dateFormat YYYY-MM-DD\n  section <a href='/example.com'>Order</a>\n  section B\n  T :a, 2026-01-01, 3d",
  ]) {
    const { warnings } = await drawnWithWarnings(source);
    assert.deepEqual(warnings, [], source);
  }
});

test("a ticket of a kanban card prints its number without the link", async () => {
  for (const base of ["https://example.com/", "/example.com/"]) {
    const { svg, warnings } = await drawnWithWarnings(
      `---\nconfig:\n  kanban:\n    ticketBaseUrl: "${base}#TICKET#"\n---\nkanban\n  a[Open]\n    b[Task]@{ ticket: T-1 }`,
    );
    assert.doesNotMatch(svg, /example\.com|<a[\s>]/);
    assert.match(svg, />T-1</);
    assert.deepEqual(codesAt(warnings), WARNED);
  }
});

test("a diagram without a link warns of nothing, whatever its kind", async () => {
  const sources = {
    ...KINDS,
    wardley: "wardley-beta\n  component A [0.7, 0.6]\n  component B [0.4, 0.5]\n  A -> B",
    address: "flowchart TD\n  A[https://example.com] --> B",
  };
  for (const [kind, source] of Object.entries(sources)) {
    const { warnings } = await drawnWithWarnings(source);
    assert.deepEqual(warnings, [], kind);
  }
});
