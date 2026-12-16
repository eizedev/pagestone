// Template inputs that once ran past the template engine's limits, broke its escaping or let
// markup through: one case each. Every case ends within the timeout, with a limit error or with
// safe output, and the next render still works.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { TemplateError } from "../../../src/engine/templates/limits.ts";
import { render } from "./helpers.ts";

/** Doubles `s` forty times with a filter: 2^40 characters unless a limit ends it. */
const doubling = (step: string) =>
  `{% assign s = 'ab' %}{% for i in (1..40) %}{% assign s = s | ${step} %}{% endfor %}{{ s | size }}`;

/** Ends with a TemplateError or with output: never a crash, never past the timeout. */
async function ends(
  files: Record<string, string>,
  data: Record<string, unknown> = {},
): Promise<string | TemplateError> {
  const started = performance.now();
  let result: string | TemplateError;
  try {
    result = await render(files, data);
  } catch (error) {
    assert.ok(error instanceof TemplateError, `not a TemplateError: ${String(error)}`);
    assert.notEqual(error.code, "template-crash");
    result = error;
  }
  assert.ok(performance.now() - started < 5_000);
  assert.equal(await render({ main: "next" }), "next");
  return result;
}

/** Expects a limit of the template engine, or the worker's heap. */
function limited(result: string | TemplateError): void {
  assert.ok(result instanceof TemplateError, "the render did not stop");
  assert.ok(["template-limit", "template-memory"].includes(result.code), result.code);
}

const long = "x".repeat(1000);

suite("each ends at a limit", () => {
  test("a reverse range, then a string that doubles", async () => {
    limited(await ends({ main: `{% assign r = (100000000..1) %}${doubling("append: s")}` }));
  });

  test("replace, which grows the text by a pattern", async () => {
    limited(await ends({ main: doubling("replace: 'a', 'aa'") }));
  });

  test("a date with a huge width", async () => {
    const result = await ends({ main: "{{ 'now' | date: '%99999999d' }}" });
    if (typeof result === "string") assert.ok(result.length < 1000);
    else limited(result);
  });

  test("a for loop with an empty body", async () => {
    limited(await ends({ main: "{% for i in (1..1000000000) %}{% endfor %}" }));
  });

  test("pop on a large array, many times", async () => {
    limited(
      await ends({
        main: "{% for i in (1..1000) %}{% assign a = (1..1000000) | pop %}{% endfor %}",
      }),
    );
  });

  test("join with a long separator", async () => {
    limited(await ends({ main: "{{ (1..1000000) | join: long }}" }, { long }));
  });

  test("array_to_sentence_string with long items", async () => {
    const main =
      "{% assign a = (1..1000000) | join: long | split: 'x' %}{{ a | array_to_sentence_string }}";
    limited(await ends({ main }, { long }));
  });
});

suite("each gives safe output or an error", () => {
  test("replace_first with $& inserts the text as it is", async () => {
    assert.equal(await ends({ main: "{{ 'ab' | replace_first: 'a', '$&$&' }}" }), "$&amp;$&amp;b");
  });

  test("strip_html on an unclosed tag", async () => {
    assert.equal(await ends({ main: "{{ v | strip_html }}" }, { v: "a<" }), "a&lt;");
  });

  test("strip_html on a tag with a line break", async () => {
    const result = await ends(
      { main: "{{ v | strip_html | raw }}" },
      { v: "<script\n>x</script\n>y" },
    );
    assert.equal(typeof result, "string");
    assert.doesNotMatch(String(result), /<script/i);
  });

  test("strip_html on '<script' repeated", async () => {
    const v = "<script".repeat(50_000);
    const result = await ends({ main: "{{ v | strip_html | size }}" }, { v });
    assert.equal(typeof result, "string");
  });

  test("blocks of one name nested in a layout", async () => {
    const files = {
      main: "{% layout base %}{% block a %}{% block a %}x{% endblock %}{% endblock %}",
      base: "{% block a %}{% endblock %}",
    };
    const result = await ends(files);
    assert.ok(result instanceof TemplateError);
    assert.equal(result.code, "template-render");
  });
});
