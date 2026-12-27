// Markdown alone, before the sanitiser: raw HTML stays text, images become their alt text, table
// alignment survives without `style`, and the limits stop a short source with a huge result.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { TEXT_LIMITS, type TextLimits } from "../../../src/engine/text/limits.ts";
import { markdownToHtml } from "../../../src/engine/text/markdown.ts";
import { cpuTime } from "../cpu-time.ts";

// the elements CommonMark with tables and strikethrough produces; nothing else comes from Markdown
const MARKDOWN_ELEMENTS = new Set(
  "p br hr h1 h2 h3 h4 h5 h6 a strong em s code pre blockquote ul ol li table thead tbody tr th td".split(
    " ",
  ),
);

const render = (source: string, limits: Partial<TextLimits> = {}) =>
  markdownToHtml(source, { ...TEXT_LIMITS, ...limits }).html;

function elements(html: string): string[] {
  const names: string[] = [];
  const pending: DefaultTreeAdapterTypes.ChildNode[] = [...parseFragment(html).childNodes];
  for (let node = pending.pop(); node; node = pending.pop()) {
    if (!("tagName" in node)) continue;
    names.push(node.tagName);
    pending.push(...node.childNodes);
  }
  return names;
}

suite("raw HTML", () => {
  test("stays text, in blocks and inline", () => {
    const source = [
      "<script>alert(1)</script>",
      "",
      "<div onclick=alert(1)>",
      "",
      "*x* <img src=x onerror=alert(1)> <iframe src=https://example.com></iframe>",
      "",
      "</div>",
      "",
      "<!-- <style>@import url(https://example.com/x.css)</style> -->",
      "",
      "<svg><foreignObject><b>x</b></foreignObject></svg>",
    ].join("\n");
    const html = render(source);
    assert.deepEqual(
      elements(html).filter((name) => !MARKDOWN_ELEMENTS.has(name)),
      [],
      html,
    );
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  });

  test("an image becomes its alternative text, without its address", () => {
    assert.equal(
      render("![A *chart*](https://example.com/x.png) ![](data:image/png;base64,iVBORw0KGgo=)"),
      "<p>A chart </p>\n",
    );
  });
});

suite("Markdown", () => {
  test("CommonMark, tables with alignment as `align`, and strikethrough", () => {
    const html = render("# Title\n\n| a | b |\n|:--|--:|\n| 1 | 2 |\n\n~~old~~ **new**");
    assert.match(html, /<h1>Title<\/h1>/);
    assert.match(html, /<th align="left">a<\/th>\n<th align="right">b<\/th>/);
    assert.match(html, /<td align="left">1<\/td>/);
    assert.doesNotMatch(html, /style=/);
    assert.match(html, /<p><s>old<\/s> <strong>new<\/strong><\/p>/);
  });

  test("a link to javascript: and the like is no link: its source stays text", () => {
    for (const address of [
      "javascript:alert(1)",
      "vbscript:x",
      "file:///etc/passwd",
      "data:text/html,x",
    ]) {
      const html = render(`[x](${address})`);
      assert.deepEqual(elements(html), ["p"], html);
    }
  });

  test("a bare address stays text: links are written as links", () => {
    assert.equal(render("see https://example.com"), "<p>see https://example.com</p>\n");
  });
});

suite("the limit of table cells", () => {
  test("tables with more cells than the limit are refused, also when rows are short", () => {
    const table = "| a | b | c | d |\n|---|---|---|---|\n" + "x\n".repeat(30) + "\n";
    assert.doesNotThrow(() => render(table.repeat(2), { tableCells: 300 }));
    assert.throws(() => render(table.repeat(3), { tableCells: 300 }), {
      code: "text-table-too-large",
    });
  });

  test("a table of one column counts its cells, however its delimiter row is written", () => {
    for (const delimiter of ["|-|", ":-"]) {
      const table = `|a|\n${delimiter}\n` + "x\n".repeat(30);
      assert.match(render(table), /<table>/);
      assert.throws(() => render(table, { tableCells: 30 }), { code: "text-table-too-large" });
    }
  });

  test("a heading with a pipe, underlined with dashes, is no table and counts no cells", () => {
    for (const heading of ["REST | MCP\n---", "| REST\n-"]) {
      const html = render(`${heading}\nText`, { tableCells: 1 });
      assert.match(html, /^<h2>.*REST.*<\/h2>\n<p>Text<\/p>\n$/);
    }
  });

  test("an indented code block that starts like a table prints as code and counts no cells", () => {
    const lines = "x\n".repeat(30);
    for (const start of [
      "    | a |\n    |---|\n",
      "    | a |\n|---|\n",
      "- item\n\n      | a |\n      |-|\n",
    ]) {
      const html = render(start + lines, { tableCells: 1 });
      assert.match(html, /<pre><code>\| a \|\n/);
      assert.doesNotMatch(html, /<table>/);
    }
  });
});

suite("limits", () => {
  test("a link reference used many times stays a link each time, up to the limit", () => {
    const uses = 3000;
    const html = render(`[r]: https://example.com/${"a".repeat(100)}\n\n` + "[x][r] ".repeat(uses));
    assert.equal(html.split("<a ").length - 1, uses);
    assert.ok(!html.includes("[r]"));
  });

  test("a short source with a huge result ends quickly at the default limits", () => {
    const columns = 256;
    const table = "|a".repeat(columns) + "|\n" + "|-".repeat(columns) + "|\n" + "x\n".repeat(300);
    const tables = (table + "\n").repeat(Math.floor(TEXT_LIMITS.sourceBytes / (table.length + 1)));
    const address = "a".repeat(64 * 1024);
    const references = `[r]: https://example.com/${address}\n\n` + "[x][r] ".repeat(20_000);
    for (const [source, code] of [
      [tables, "text-table-too-large"],
      [references, "text-output-too-large"],
    ] as const) {
      const { ms } = cpuTime(() => {
        assert.throws(() => render(source), { code });
      });
      assert.ok(ms < 2000, code);
    }
  });
});
