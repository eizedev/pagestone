// The warning text-content-dropped (#561): what sanitising leaves out of a text block, counted by
// kind and named nowhere, so a script or a client can tell a reader that a link or an image went.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { renderBlock, resolveLocale, type RenderWarning } from "../../../src/engine/index.ts";
import type { TextFormat } from "../../../src/engine/text/text-block.ts";

/** The warnings of one text block, rendered as the blocks of a report render it. */
function warningsOf(format: TextFormat, content: string): RenderWarning[] {
  const warnings: RenderWarning[] = [];
  renderBlock(
    { type: "text", format, content },
    {
      locale: resolveLocale({ tag: "en-GB" }),
      data: () => undefined,
      warn: (warning) => warnings.push(warning),
    },
  );
  return warnings;
}

const messages = (format: TextFormat, content: string) =>
  warningsOf(format, content).map(({ code, path, message }) => ({ code, path, message }));

const dropped = (what: string) => [
  {
    code: "text-content-dropped",
    path: "/content",
    message: `The text left out ${what} that a report does not print; the rest of it prints.`,
  },
];

suite("a text block that loses something", () => {
  test("counts Markdown links outside https, mailto and fragments, and its images", () => {
    const source = "[a](HTTP://example.com) [b](docs/page.md) [c](https://example.com) [d](#top)";
    assert.deepEqual(messages("markdown", source), dropped("2 link addresses"));
    assert.deepEqual(
      messages("markdown", "![Logo](https://example.com/logo.png)"),
      dropped("1 image"),
    );
  });

  test("blames no value for braces in a report that declares none", () => {
    assert.deepEqual(messages("markdown", "[a]({{x}})"), dropped("1 link address"));
  });

  test("counts each kind an HTML fragment loses", () => {
    const html =
      '<p style="color:red" class="lead">A <a href="http://example.com">link</a></p>' +
      '<img src="data:image/png;base64,AAAA"><svg><circle r="5"/></svg><form>Name</form>';
    assert.deepEqual(
      messages("html", html),
      dropped("1 link address, 2 images, 1 element and 2 attributes"),
    );
  });

  test("counts a style sheet or a script before any text, which the parser puts into the head", () => {
    assert.deepEqual(
      messages("html", "<style>p { color: red }</style><p>Text</p>"),
      dropped("1 element"),
    );
  });

  test("names nothing of the text, such as an address", () => {
    const [warning] = warningsOf("html", '<a href="http://intranet.example/secret">x</a>');
    assert.ok(warning !== undefined);
    assert.doesNotMatch(warning.message, /intranet|secret|http/);
  });

  test("stays silent for a text that prints as sent, comments included", () => {
    assert.deepEqual(
      warningsOf("markdown", "## Uptime\n\nSee [the SLA](https://example.com)."),
      [],
    );
    assert.deepEqual(warningsOf("html", '<p>A <!-- note --> <a href="#top">top</a></p>'), []);
    // the language of a fenced block, tables with alignment, titles and numbered lists print too
    const markdown =
      "```js\nlet a = 1;\n```\n\n| a | b |\n| :- | -: |\n| 1 | 2 |\n\n" +
      '[x](https://example.com "Title")\n\n3. three\n4. four';
    assert.deepEqual(warningsOf("markdown", markdown), []);
    // raw HTML in Markdown prints as text, as written: nothing is dropped
    assert.deepEqual(warningsOf("markdown", '<span style="color:red">x</span>'), []);
  });
});

suite("a link the print page would drop", () => {
  test("counts as a dropped address, and one it prints does not", () => {
    const html = (href: string) => messages("html", `<a href="${href}">x</a>`);
    const lost = [
      "mailto:a@example.com?attach=report.pdf",
      "mailto:a@example.com?subject=x;attach=y",
      "https://exa mple.com",
      "https://[example",
    ];
    for (const href of lost) assert.deepEqual(html(href), dropped("1 link address"), href);
    const printed = [
      "mailto:a@example.com?subject=Report&amp;cc=b@example.com",
      "https://b\u00fccher.example/\u00fc",
      " https://example.com",
      "#t\u00f6p",
    ];
    for (const href of printed) assert.deepEqual(html(href), [], href);
    const source = "[a](mailto:a@example.com?attach=x) [b](https://example.com)";
    assert.deepEqual(messages("markdown", source), dropped("1 link address"));
  });
});

// what DOMPurify records as removed, and how each counts: text/dropped.ts relies on it
suite("what counts as one", () => {
  const shapes: readonly (readonly [string, string])[] = [
    ['<picture><source srcset="a.png"><img src="a.png"></picture>', "1 image"],
    ['<svg><g><circle r="5"/><rect width="5"/></g></svg>', "1 image"],
    ["<form><input><button>Send</button></form>", "3 elements"],
    ['<p data-id="7" onclick="x()">Text</p>', "2 attributes"],
    ['<p id="ps-chart">Text</p>', "1 attribute"],
    ["<template><p>Text</p></template><p>More</p>", "1 element"],
    ["<script>x()</script><p>Text</p>", "1 element"],
  ];
  for (const [html, what] of shapes) {
    test(`counts ${what} in ${html}`, () => {
      assert.deepEqual(messages("html", html), dropped(what));
    });
  }
});
