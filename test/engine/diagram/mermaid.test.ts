// Mermaid diagrams drawn in Chromium: the image a block becomes, hostile diagram text, the limits
// and the errors. Every browser sends its traffic to the trap, so a request that got through would
// show there, and nothing leaves the machine.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import {
  createChromiumEngine,
  DiagramError,
  PdfEngineError,
  renderDiagramBlock,
  type ChromiumEngine,
  type DiagramBlock,
  type DiagramBlockOptions,
  type DiagramErrorCode,
  type MermaidRenderer,
} from "../../../src/engine/index.ts";
import { launchInto, startTrap, testEngine, trappedBrowser, type Trap } from "../pdf/trap.ts";

let trap: Trap;
let engine: ChromiumEngine;

before(async () => {
  trap = await startTrap();
  engine = testEngine({ launch: launchInto(trap) });
});
after(async () => {
  await engine.close();
  await trap.close();
});

const mermaid = (content: string): DiagramBlock => ({
  type: "diagram",
  format: "mermaid",
  content,
});
const PATH = "/sections/0/blocks/2";

/** The block's image, checked to reach nothing on the way. */
async function draw(content: string, options: DiagramBlockOptions = {}): Promise<string> {
  const before = { requests: trap.requests.length, connections: trap.connections() };
  try {
    return await renderDiagramBlock(engine, mermaid(content), { path: PATH, ...options });
  } finally {
    assert.deepEqual(trap.requests.slice(before.requests), []);
    assert.equal(trap.connections(), before.connections);
  }
}

/** The SVG inside an image a block became. */
function svgOf(image: string): string {
  const data = /^<img src="data:image\/svg\+xml;base64,([^"]+)" alt="[^"]*">$/.exec(image)?.[1];
  assert.ok(data, "an <img> with a data: SVG");
  return Buffer.from(data, "base64").toString("utf8");
}

/** Whether `promise` rejects with a DiagramError of `code` at the block's path. */
async function failsWith(promise: Promise<unknown>, code: DiagramErrorCode): Promise<DiagramError> {
  let caught: unknown;
  await assert.rejects(promise, (error) => {
    caught = error;
    return error instanceof DiagramError && error.code === code && error.path === PATH;
  });
  return caught as DiagramError;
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
    assert.match(svg, /font-size:\s*12\.6\d*px/);
  });

  test("the common kinds of diagram draw without HTML", async () => {
    const kinds = [
      "sequenceDiagram\n  Alice->>Bob: Hello",
      "classDiagram\n  class Order\n  Order : +total()",
      "stateDiagram-v2\n  [*] --> Open\n  Open --> Closed",
      "erDiagram\n  CUSTOMER ||--o{ ORDER : places",
      "gantt\n  dateFormat YYYY-MM-DD\n  section A\n  Task :a1, 2026-01-01, 3d",
      'pie\n  "Up" : 99\n  "Down" : 1',
      "mindmap\n  root\n    A\n    B",
      "timeline\n  2025 : Start\n  2026 : Release",
    ];
    for (const kind of kinds) assert.match(svgOf(await draw(kind)), /^<svg /);
  });

  test("the same diagram gives the same image", async () => {
    const source = "flowchart TD\n  A --> B\n  B --> C";
    assert.equal(await draw(source), await draw(source));
  });

  test("the image shows in the print page, where JavaScript is off", async () => {
    const image = await draw("flowchart LR\n  A --> B");
    const pdf = await engine.print(`<!doctype html><html lang=en><title>T</title>${image}`);
    assert.equal(Buffer.from(pdf.subarray(0, 5)).toString("latin1"), "%PDF-");
    // the same document in a page that, like the print page, runs no script of its own
    const browser = await trappedBrowser(trap);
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

  test("long dotted and dashed edges pass: Mermaid writes a dash entry for every 2 units", async () => {
    const kinds = [
      "flowchart LR\n  A[Start] --> B{Ok?}\n  B -- yes --> C[Done]\n  B -. no .-> D[Retry]\n  D ==> A",
      "classDiagram\n  Animal <|-- Duck\n  Animal <|.. Fish\n  Duck ..> Fish : uses",
      "erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  CUSTOMER }|..|{ ADDRESS : uses",
    ];
    for (const kind of kinds) {
      const drawn = svgOf(await draw(kind));
      // the lists are longer than drawings once were allowed, which refused these diagrams
      const longest = Math.max(
        ...[...drawn.matchAll(/stroke-dasharray:([^;"]*)/g)].map(
          ([, list = ""]) => list.trim().split(/[\s,]+/).length,
        ),
      );
      assert.ok(longest > 64, `a dash array of ${String(longest)} entries`);
    }
  });
});

suite("hostile diagram text", () => {
  test("script and HTML in labels stay text, and no HTML label is drawn", async () => {
    const svg = svgOf(
      await draw(
        'flowchart TD\n  A["<script>alert(1)</script>"] --> B["<img src=x onerror=alert(1)>"]\n' +
          "  B --> C[<b>bold</b>]",
      ),
    );
    assert.doesNotMatch(svg, /<script|<img|onerror=|<foreignObject/i);
  });

  test("a click directive fails the block: a diagram holds no links", async () => {
    for (const click of ['click A "javascript:alert(1)"', 'click B href "https://example.com"']) {
      await failsWith(draw(`flowchart TD\n  A --> B\n  ${click}`), "diagram-content");
    }
  });

  const loosen = {
    securityLevel: "loose",
    htmlLabels: true,
    flowchart: { htmlLabels: true },
    themeCSS: ".node rect { stroke-dasharray: 7 13 }",
    themeVariables: { fontFamily: "Probe Sans" },
    secure: [],
  };
  const label = 'A["<i>x</i>"] --> B';
  const directives: Record<string, string> = {
    "an init directive": `%%{init: ${JSON.stringify(loosen)}}%%\nflowchart TD\n  ${label}`,
    "front matter": `---\nconfig: ${JSON.stringify(loosen)}\n---\nflowchart TD\n  ${label}`,
  };
  for (const [name, source] of Object.entries(directives)) {
    test(`${name} cannot loosen security, bring HTML labels or change the design`, async () => {
      const svg = svgOf(await draw(source));
      assert.doesNotMatch(svg, /foreignObject|7 13|Probe Sans/);
    });
  }

  test("an external image or style in the diagram fails the block and reaches nothing", async () => {
    const outside = `${trap.origin}/x.png`;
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

  test("deep nesting draws or fails with a diagram error, within the time limit", async () => {
    const depth = 60;
    const open = Array.from({ length: depth }, (_, n) => `subgraph S${String(n)}`).join("\n");
    const source = `flowchart TD\n${open}\nA --> B\n${"end\n".repeat(depth)}`;
    const started = Date.now();
    try {
      await draw(source, { limits: { timeMs: 5000 } });
    } catch (error) {
      assert.ok(error instanceof DiagramError, String(error));
    }
    assert.ok(Date.now() - started < 8000);
  });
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
    await failsWith(draw("no diagram here"), "diagram-syntax");
  });

  test("a crash or a navigation while drawing names the block's path", async () => {
    for (const code of ["crash", "navigation"] as const) {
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
    const closed = createChromiumEngine({ launch: launchInto(trap) });
    await closed.close();
    await assert.rejects(renderDiagramBlock(closed, mermaid("flowchart TD\n  A --> B")), {
      name: "PdfEngineError",
    });
  });
});
