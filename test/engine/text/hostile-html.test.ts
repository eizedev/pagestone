// HTML texts within their source limit that would cost far more than their size: the limits hold
// while the text is read, not once its tree is built.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { TEXT_LIMITS } from "../../../src/engine/text/limits.ts";
import { sanitiseHtml } from "../../../src/engine/text/sanitise.ts";
import { createPurifier } from "../../../src/engine/purifier.ts";
import { cpuTime } from "../cpu-time.ts";

/** The fixed bound of docs/concepts/text.md, stated here so that a change of it shows. */
const MOST_PARTS = 1000;
const sanitise = (html: string, limits = TEXT_LIMITS) => sanitiseHtml(html, limits);
const numbered = (count: number, one: (index: number) => string) =>
  Array.from({ length: count }, (_, index) => one(index)).join("");

/** Asserts that `html` is within the source limit and refused with `code` at once. */
function refusedAtOnce(html: string, code: string, limits = TEXT_LIMITS) {
  assert.ok(Buffer.byteLength(html) <= TEXT_LIMITS.sourceBytes);
  const { ms } = cpuTime(() => {
    assert.throws(() => sanitise(html, limits), { code });
  });
  assert.ok(ms < 500, `${String(ms)} ms`);
}

suite("a text that makes far more elements than it has", () => {
  // each <b> differs, so the parser repeats all of them in every later paragraph
  const html = (open: number, paragraphs: number) =>
    `<p>${numbered(open, (index) => `<b id=${String(index)}>`)}</p>${"<p>x</p>".repeat(paragraphs)}`;

  test("is refused by its nesting while it is read", () => {
    refusedAtOnce(html(600, 30_000), "text-nesting-too-deep");
  });

  test("is refused by its size while it is read", () => {
    refusedAtOnce(html(90, 30_000), "text-output-too-large");
  });
});

suite("an element with very many parts", () => {
  test("is refused by its attributes", () => {
    const attributes = (count: number) => numbered(count, (index) => ` a${String(index)}`);
    refusedAtOnce(`<p${attributes(30_000)}>x</p>`, "text-too-complex");
    refusedAtOnce(`<p${attributes(MOST_PARTS + 1)}>x</p>`, "text-too-complex");
    assert.equal(sanitise(`<p${attributes(MOST_PARTS)}>x</p>`).html, "<p>x</p>");
  });

  test("is refused by the attributes later tags add to it", () => {
    refusedAtOnce(
      numbered(15_000, (index) => `<body a${String(index)}>`),
      "text-too-complex",
    );
  });

  test("is refused by its options and slots", () => {
    refusedAtOnce(`<select>${"<option>".repeat(30_000)}`, "text-too-complex");
    refusedAtOnce("<slot>x</slot>".repeat(15_000), "text-too-complex");
    assert.equal(sanitise(`<select>${"<option>x".repeat(3)}</select>`).html, "xxx");
  });
});

suite("an element that goes and leaves its content", () => {
  test("takes time with its content, not with the square of it", () => {
    const { result, ms } = cpuTime(() => sanitise(`<main>${"<p>x</p>".repeat(30_000)}</main>`));
    assert.equal(result.html.length, 30_000 * "<p>x</p>".length);
    assert.equal(result.dropped.elements, 1);
    assert.ok(ms < 2500, `${String(ms)} ms`);
  });

  test("has its content checked, at every level", () => {
    const bad = '<p onclick="x">a</p><script>b</script><font><b style="x">c</b><i>d</i></font>';
    const { html, dropped } = sanitise(`<main>${bad}<section>${bad}</section></main>`);
    const clean = "<p>a</p><b>c</b><i>d</i>";
    assert.equal(html, clean + clean);
    assert.deepEqual(dropped, {
      links: 0,
      bracedLinks: 0,
      images: 0,
      elements: 6,
      attributes: 4,
    });
  });

  test("goes with its content where DOMPurify's own list says so", () => {
    const tags =
      "annotation-xml article audio center desc font head iframe math mi noembed noframes noscript section script selectedcontent style svg template title video x-y xmp";
    const { ALLOWED_TAGS, ALLOWED_ATTR } = { ALLOWED_TAGS: ["p", "b", "i"], ALLOWED_ATTR: [] };
    const plain = createPurifier();
    for (const tag of tags.split(" ")) {
      const html = `<p>a</p><${tag}><b>b</b><i>c</i></${tag}><p>d</p>`;
      assert.equal(sanitise(html).html, plain.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR }), tag);
    }
  });
});
