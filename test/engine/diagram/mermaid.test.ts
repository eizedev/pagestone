// Mermaid diagrams drawn in Chromium: the image a block becomes, hostile diagram text, the limits
// and the errors, drawn through the trap (drawing.ts). Every kind of diagram: kinds.test.ts.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  createChromiumEngine,
  DiagramError,
  PdfEngineError,
  renderDiagramBlock,
  type DiagramErrorCode,
  type MermaidRenderer,
  type RenderWarning,
} from "../../../src/engine/index.ts";
import { diagramTheme } from "../../../src/engine/diagram/theme.ts";
import { launchInto, trappedBrowser } from "../pdf/trap.ts";
import { drawing, mermaid, PATH, svgOf } from "./drawing.ts";

const diagrams = drawing();
const draw = diagrams.draw;

/** Whether `promise` rejects with a DiagramError of `code` at the block's path. */
async function failsWith(promise: Promise<unknown>, code: DiagramErrorCode): Promise<DiagramError> {
  let caught: unknown;
  await assert.rejects(promise, (error) => {
    caught = error;
    return error instanceof DiagramError && error.code === code && error.path === PATH;
  });
  return caught as DiagramError;
}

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

suite("a diagram becomes an image", () => {
  test("a flowchart, as an <img> with its accTitle as alternative text, never inline SVG", async () => {
    const image = await draw("flowchart LR\n  accTitle: Order flow\n  A[Order] --> B[Invoice]");
    assert.match(image, /^<img [^>]*alt="Order flow">$/);
    const svg = svgOf(image);
    assert.match(svg, /^<svg [^>]*\swidth="\d+"/);
    assert.match(svg, /^<svg [^>]*\sheight="\d+"/);
    assert.match(svg, />Invoice</);
    // the labels in the body text's size, 9.5 pt
    assert.match(svg, /font-size="12\.67"/);
  });

  test("the image shows in the print page, where JavaScript is off", async () => {
    const image = await draw("flowchart LR\n  A --> B");
    const pdf = await diagrams.engine.print(
      `<!doctype html><html lang=en><title>T</title>${image}`,
    );
    assert.equal(Buffer.from(pdf.subarray(0, 5)).toString("latin1"), "%PDF-");
    // the same document in a page that, like the print page, runs no script of its own
    const browser = await trappedBrowser(diagrams.trap);
    try {
      const page = await browser.newPage({ javaScriptEnabled: false });
      await page.setContent(image);
      const width = await page.evaluate(async () => {
        const img = document.images[0];
        if (img === undefined) return 0;
        await img.decode();
        return img.naturalWidth;
      });
      assert.ok(width > 0);
    } finally {
      await browser.close();
    }
  });
});

suite("the check of the SVG", () => {
  test("diagrams of a real size pass the check of their SVG", async () => {
    const lines = (count: number, line: (n: number) => string) =>
      Array.from({ length: count }, (_, n) => `  ${line(n)}`).join("\n");
    const kinds = [
      `flowchart LR\n${lines(30, (n) => `N${String(n)}[Step ${String(n)}] --> N${String(n + 1)}`)}`,
      `classDiagram\n${lines(40, (n) => `C${String(n)} <|-- C${String(n + 1)}`)}`,
      `erDiagram\n${lines(40, (n) => `E${String(n)} ||--o{ E${String(n + 1)} : has`)}`,
      `stateDiagram-v2\n${lines(30, (n) => `S${String(n)} --> S${String(n + 1)}`)}`,
      // dense edges: each carries its arrow at its end, once, however long its path
      `flowchart TD\n${lines(144, (n) => `A${String(n % 12)} --> B${String(Math.floor(n / 12))}`)}`,
    ];
    for (const kind of kinds) assert.match(svgOf(await draw(kind)), /^<svg /);
  });

  test("dotted and dashed edges pass", async () => {
    const kinds = [
      "flowchart LR\n  A[Start] --> B{Ok?}\n  B -- yes --> C[Done]\n  B -. no .-> D[Retry]\n  D ==> A",
      "classDiagram\n  Animal <|-- Duck\n  Animal <|.. Fish\n  Duck ..> Fish : uses",
      "erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  CUSTOMER }|..|{ ADDRESS : uses",
      // the frame of a group, which is dashed
      "architecture-beta\n  group api(cloud)[API]\n  service db(database)[DB] in api",
    ];
    for (const kind of kinds) assert.match(svgOf(await draw(kind)), /stroke-dasharray="/);
  });
});

test("an animated edge prints as its line", async () => {
  for (const edge of ["animate: true", "animation: slow", "step: 1"]) {
    const svg = svgOf(await draw(`flowchart LR\n  A e1@--> B\n  e1@{ ${edge} }`));
    assert.doesNotMatch(svg, /<animate/);
    assert.match(svg, />A<.*>B</s);
  }
});

suite("hostile diagram text", () => {
  test("script and HTML in labels stay text, and no HTML label is drawn", async () => {
    const svg = svgOf(
      await draw(
        'flowchart TD\n  A["<script>alert(1)</script>"] --> B["<img src=x onerror=alert(1)>"]\n' +
          "  B --> C[<b>bold</b>]",
      ),
    );
    assert.doesNotMatch(svg, /<script|<img|<foreignObject|<[^>]*\sonerror=/i);
    // as the author wrote them
    assert.match(svg, />&lt;script&gt;alert\(1\)</);
  });

  test("an external image or style in the diagram fails the block and reaches nothing", async () => {
    const outside = `${diagrams.trap.origin}/x.png`;
    for (const source of [
      `flowchart TD\n  A@{ img: "${outside}", label: "x" } --> B`,
      `flowchart TD\n  A --> B\n  style A fill:url(${outside})`,
    ]) {
      try {
        assert.doesNotMatch(svgOf(await draw(source)), /url\(http|href="http/);
      } catch (error) {
        assert.ok(error instanceof DiagramError, String(error));
      }
    }
  });
});

suite("the links of a diagram", () => {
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
      await failsWith(draw(source), "diagram-content");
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
    await failsWith(draw(source), "diagram-content");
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
      assert.doesNotMatch(svgOf(await draw(source)), /example\.com|<a[\s>]/);
    }
  });
});

/** Settings that would loosen the drawing or change the design, none of which a diagram may set. */
const LOOSEN = {
  securityLevel: "loose",
  htmlLabels: true,
  flowchart: { htmlLabels: true },
  themeCSS: ".node rect { stroke-dasharray: 7 13 }",
  theme: "forest",
  themeVariables: { fontFamily: "Probe Sans", primaryColor: "red" },
  fontFamily: "Probe Sans",
  fontSize: 2 * diagramTheme().fontSize,
  linkSchemes: ["javascript"],
  imageLabels: true,
  output: { cssVariables: true },
  maxEdges: 1e9,
  limits: { maxDepth: 1e9 },
  secure: [],
  // what the drawing page moves the locked settings to
  design: { locked: "x" },
};

suite("the settings in a diagram", () => {
  const label = 'A["<i>x</i>"] --> B';
  const directives: Record<string, string> = {
    "an init directive": `%%{init: ${JSON.stringify(LOOSEN)}}%%\nflowchart TD\n  ${label}`,
    "front matter": `---\nconfig: ${JSON.stringify(LOOSEN)}\n---\nflowchart TD\n  ${label}`,
  };
  for (const [name, source] of Object.entries(directives)) {
    test(`${name} cannot loosen security, bring HTML labels or change the design`, async () => {
      assert.equal(await draw(source), await draw(`flowchart TD\n  ${label}`));
    });
  }
});

suite("limits", () => {
  /** A renderer that must not be called. */
  const unused: MermaidRenderer = {
    renderMermaid: () => Promise.reject(new Error("the renderer was called")),
  };

  test("a source over sourceBytes fails before anything is drawn", async () => {
    const block = mermaid(`flowchart TD\n${"  A --> B\n".repeat(6000)}`);
    const error = await failsWith(
      renderDiagramBlock(unused, block, { path: PATH }),
      "diagram-source-too-large",
    );
    assert.equal(error.limit, 50 * 1024);
  });

  test("more edges than the limit fail the block", async () => {
    const edges = Array.from({ length: 21 }, (_, n) => `  N${String(n)} --> N${String(n + 1)}`);
    const error = await failsWith(
      draw(`flowchart TD\n${edges.join("\n")}`, { limits: { edges: 20 } }),
      "diagram-too-many-edges",
    );
    assert.equal(error.limit, 20);
  });

  test("the limit counts the connections of other kinds than flowcharts", async () => {
    const lines = Array.from({ length: 21 }, (_, n) => String(n));
    for (const source of [
      `sequenceDiagram\n${lines.map(() => "  A->>B: x").join("\n")}`,
      `stateDiagram-v2\n${lines.map((n) => `  s${n} --> t${n}`).join("\n")}`,
      `sankey-beta\n${lines.map((n) => `a,b${n},1`).join("\n")}`,
    ]) {
      await failsWith(draw(source, { limits: { edges: 20 } }), "diagram-too-many-edges");
    }
  });

  test("an SVG over outputBytes fails the block", async () => {
    await failsWith(
      draw("flowchart TD\n  A --> B", { limits: { outputBytes: 1000 } }),
      "diagram-output-too-large",
    );
  });

  test("a diagram that takes longer than timeMs is stopped, and the next one draws", async () => {
    await failsWith(draw("flowchart TD\n  A --> B", { limits: { timeMs: 1 } }), "diagram-timeout");
    assert.match(await draw("flowchart TD\n  A --> B"), /^<img /);
  });

  test("nesting deeper than Mermaid takes fails the block", async () => {
    const nested = (depth: number) => {
      const open = Array.from({ length: depth }, (_, n) => `subgraph S${String(n)}`).join("\n");
      return `flowchart TD\n${open}\nA --> B\n${"end\n".repeat(depth)}`;
    };
    assert.match(await draw(nested(20)), /^<img /);
    await failsWith(draw(nested(150)), "diagram-content");
  });
});

test("a page that answers with more than outputBytes fails the block too", async () => {
  // as a page that was taken over could, past Mermaid's own limit
  const taken: MermaidRenderer = {
    renderMermaid: () => Promise.resolve(`<svg>${"x".repeat(1000)}</svg>`),
  };
  const block = { type: "diagram", format: "mermaid", content: "flowchart TD" } as const;
  await assert.rejects(
    renderDiagramBlock(taken, block, { limits: { outputBytes: 1000 } }),
    (error) => error instanceof DiagramError && error.code === "diagram-output-too-large",
  );
});

suite("errors", () => {
  test("a broken diagram names the block's path and the line, never the source", async () => {
    const error = await failsWith(
      draw("flowchart TD\n  A --> B\n  B --> --> secret"),
      "diagram-syntax",
    );
    assert.equal(error.line, 3);
    assert.doesNotMatch(error.message, /secret|-->/);
  });

  test("text that is no diagram is a syntax error", async () => {
    const error = await failsWith(draw("no diagram here"), "diagram-syntax");
    assert.equal(error.line, undefined);
  });

  test("a crash or a navigation while drawing names the block's path", async () => {
    for (const code of ["print-crash", "print-navigation"] as const) {
      const failing: MermaidRenderer = {
        renderMermaid: () => Promise.reject(new PdfEngineError(code, "x")),
      };
      const error = await failsWith(
        renderDiagramBlock(failing, mermaid("flowchart TD\n  A --> B"), { path: PATH }),
        "diagram-aborted",
      );
      assert.ok(error.cause instanceof PdfEngineError);
    }
  });

  test("a closed engine draws nothing", async () => {
    const closed = createChromiumEngine({ launch: launchInto(diagrams.trap) });
    await closed.close();
    await assert.rejects(renderDiagramBlock(closed, mermaid("flowchart TD\n  A --> B")), {
      name: "PdfEngineError",
    });
  });
});
