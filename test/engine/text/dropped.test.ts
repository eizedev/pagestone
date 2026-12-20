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
    // raw HTML in Markdown prints as text, as written: nothing is dropped
    assert.deepEqual(warningsOf("markdown", '<span style="color:red">x</span>'), []);
  });
});
