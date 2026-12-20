// A text block from start to end: both formats through the one sanitising path, and its limits.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { CODES } from "../../../src/engine/codes/index.ts";
import { TEXT_LIMITS, TextLimitError } from "../../../src/engine/text/limits.ts";
import { renderTextBlock, type TextFormat } from "../../../src/engine/text/text-block.ts";

const render = (format: TextFormat, content: string) =>
  renderTextBlock({ type: "text", format, content });

suite("both formats", () => {
  test("Markdown and HTML give the same sanitised HTML for the same text", () => {
    const markdown = render(
      "markdown",
      "## Uptime\n\nAll **99.9 %**, see [the SLA](https://example.com/sla).",
    );
    const html = render(
      "html",
      '<h2 class="x">Uptime</h2>\n<p style="color:red">All <strong>99.9 %</strong>, see' +
        ' <a href="https://example.com/sla" target="_blank">the SLA</a>.</p>\n',
    );
    assert.equal(markdown, html);
  });

  test("a Markdown link outside https, mailto and fragments keeps only its text", () => {
    assert.equal(
      render("markdown", "[a](http://example.com) [b](/x) [c](#top) [d](mailto:x@example.com)"),
      '<p><a>a</a> <a>b</a> <a href="#top">c</a> <a href="mailto:x@example.com">d</a></p>\n',
    );
  });

  test("an HTML fragment loses what is not text, and keeps the words", () => {
    assert.equal(
      render("html", "<div>Hello <script>alert(1)</script><form>World<input></form></div>"),
      "<div>Hello World</div>",
    );
  });
});

suite("limits", () => {
  test("a source over the limit is refused before it is parsed", () => {
    const content = "x".repeat(TEXT_LIMITS.sourceBytes + 1);
    for (const format of ["markdown", "html"] as const) {
      assert.throws(() => render(format, content), { code: "text-source-too-large" });
    }
  });

  test("the limit counts UTF-8 bytes, not characters", () => {
    const content = "ä".repeat(600);
    const limits = { sourceBytes: 1000 };
    assert.throws(
      () => renderTextBlock({ type: "text", format: "html", content }, { limits }),
      TextLimitError,
    );
  });

  test("an output over the limit is refused, for both formats", () => {
    const limits = { outputBytes: 100 };
    const block = (format: TextFormat, content: string) => ({
      type: "text" as const,
      format,
      content,
    });
    // Markdown grows on its way to HTML: the source is under the limit, its HTML over it
    assert.throws(() => renderTextBlock(block("markdown", "- a\n".repeat(20)), { limits }), {
      code: "text-output-too-large",
    });
    assert.throws(() => renderTextBlock(block("html", "<p>x</p>".repeat(20)), { limits }), {
      code: "text-output-too-large",
    });
  });

  test("a limit given as an option replaces the default", () => {
    const deep = "<div>".repeat(20) + "x";
    assert.doesNotThrow(() => render("html", deep));
    assert.throws(
      () =>
        renderTextBlock(
          { type: "text", format: "html", content: deep },
          { limits: { nestingDepth: 10 } },
        ),
      { code: "text-nesting-too-deep" },
    );
  });
});

suite("tables", () => {
  test("the table cells of an HTML fragment count against the limit, as those of Markdown do", () => {
    const limits = { tableCells: 4 };
    const cells = (count: number) => `<table><tr>${"<td>x</td>".repeat(count)}</tr></table>`;
    const html = (content: string) =>
      renderTextBlock({ type: "text", format: "html", content }, { limits });
    assert.match(html(cells(4)), /<td>x<\/td>/);
    assert.throws(() => html(cells(5)), { code: "text-table-too-large" });
    // a cell counts each slot it spans
    assert.match(html(`<table><tr><td colspan="2" rowspan="2">x</td></tr></table>`), /colspan/);
    assert.throws(() => html(`<table><tr><td colspan="5">x</td></tr></table>`), {
      code: "text-table-too-large",
    });
    assert.throws(() => html(`<table><tr><td rowspan="0">x</td></tr></table>`), {
      code: "text-table-too-large",
    });
    // header cells count too
    assert.throws(() => html(`<table><tr><th>a</th>${"<td>x</td>".repeat(4)}</tr></table>`), {
      code: "text-table-too-large",
    });
  });
});

suite("the message of a limit", () => {
  test("a source over the limit says its size and the limit in KiB, and what to do", () => {
    const content = "x".repeat(3 * 1024 * 1024);
    assert.throws(
      () => render("markdown", content),
      (error: unknown) => {
        assert.ok(error instanceof TextLimitError);
        assert.match(error.message, /\b3072 KiB\b.*\b256 KiB\b/);
        assert.ok(error.message.endsWith(CODES["text-source-too-large"].action), error.message);
        assert.match(error.message, /limits\.text\.sourceBytes/);
        return true;
      },
    );
  });
});
