// Named values in a text block: they go in after the text is parsed and sanitised, so none is read
// as Markdown or HTML, none adds to a link's address, and the limits count what they make.
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderTextBlock, type TextFormat } from "../../../src/engine/text/text-block.ts";
import type { FilledValues } from "../../../src/engine/values/fill.ts";
import type { RenderWarning } from "../../../src/engine/warnings.ts";

const values = (given: Record<string, string>): FilledValues =>
  new Map(
    Object.entries(given).map(([name, value]) => [
      name,
      { shown: value, given: value, declared: { name, type: "text" as const } },
    ]),
  );

function render(format: TextFormat, content: string, given: Record<string, string>) {
  const warnings: RenderWarning[] = [];
  const html = renderTextBlock(
    { type: "text", format, content },
    { values: values(given), warn: (warning) => warnings.push(warning) },
  );
  return { html: html.trim(), warnings: warnings.map(({ message }) => message) };
}

const HOSTILE = '**b** <b>x</b> <script>alert(1)</script> &amp; "q" [l](https://a.b) {{y}} | \n# h';
const ESCAPED =
  "**b** &lt;b&gt;x&lt;/b&gt; &lt;script&gt;alert(1)&lt;/script&gt; &amp;amp; &quot;q&quot; [l](https://a.b) {{y}} | \n# h";

test("a value prints as typed in both formats, in code and in a table too", () => {
  const given = { x: HOSTILE, y: "never" };
  assert.equal(render("markdown", "a {{x}}", given).html, `<p>a ${ESCAPED}</p>`);
  assert.equal(render("markdown", "`{{ x }}`", given).html, `<p><code>${ESCAPED}</code></p>`);
  assert.equal(render("html", "<p>{{x}}</p>", given).html, `<p>${ESCAPED}</p>`);
  assert.ok(render("markdown", "|a|\n|-|\n|{{x}}|", given).html.includes(`<td>${ESCAPED}</td>`));
});

test("a name with characters of Markdown stays one placeholder", () => {
  for (const name of ["a-_b_", "a--b", "a_b_c", "a-_b_-_c_"]) {
    const text = `*x* {{${name}}} [{{ ${name} }}](https://a.b/{{${name}}})`;
    const html = '<p><em>x</em> 1 <a href="https://a.b/1">1</a></p>';
    assert.equal(render("markdown", text, { [name]: "1" }).html, html, name);
  }
});

test("a placeholder no value has stays as it stands", () => {
  assert.equal(
    render("markdown", "{{y}} {{ }} {{a b}}", { x: "1" }).html,
    "<p>{{y}} {{ }} {{a b}}</p>",
  );
});

const link = (address: string, x: string) => render("markdown", `[t](${address})`, { x });
const kept = (address: string) => ({ html: `<p><a href="${address}">t</a></p>`, warnings: [] });

test("a link's address takes a value percent-encoded, so it adds no part to the address", () => {
  assert.deepEqual(
    link("https://a.b/{{x}}", 'c/../d?e=1#f"&'),
    kept("https://a.b/c%2F..%2Fd%3Fe%3D1%23f%22%26"),
  );
  assert.deepEqual(
    link("mailto:{{x}}?subject=s", "a@b.c&attach=/etc/passwd"),
    kept("mailto:a@b.c%26attach%3D%2Fetc%2Fpasswd?subject=s"),
  );
  const html = '<a href="https://a.b/?q={{ x }}&amp;r=1" title="{{x}}">t</a>';
  assert.equal(
    render("html", html, { x: "1&2" }).html,
    '<a href="https://a.b/?q=1%262&amp;r=1" title="{{x}}">t</a>',
  );
});

test("a link's address takes no other host from a value, and dots and commas where they are text", () => {
  assert.deepEqual(link("https://a.b/{{x}}", "@c.d"), kept("https://a.b/%40c.d"));
  assert.deepEqual(link("https://a.b/{{x}}", "1..2"), kept("https://a.b/1..2"));
  assert.deepEqual(link("https://a.b/c/../{{x}}", "1"), kept("https://a.b/c/../1"));
  assert.deepEqual(
    link("mailto:a@b.c,d@e.f?cc={{x}}", "g@h.i"),
    kept("mailto:a@b.c,d@e.f?cc=g@h.i"),
  );
  assert.deepEqual(link("#{{x}}", "1"), kept("#1"));
  assert.deepEqual(link("https://a.b/?q={{x}}", "../a,b"), kept("https://a.b/?q=..%2Fa%2Cb"));
  assert.deepEqual(
    link("mailto:a@b.c?subject={{x}}", "1, 2"),
    kept("mailto:a@b.c?subject=1%2C%202"),
  );
});

test("a link's address is dropped with the warning when a value makes it none, or is all of it", () => {
  const dropped = [
    "The text left out 1 link address that a report does not print; the rest of it prints.",
  ];
  for (const [address, x] of [
    ["https://{{x}}/", "a/b"],
    ["mailto:a@b.c?{{x}}=1", "attach"],
    ["https://a.b{{x}}", "@c.d"],
    ["https://a.b{{x}}", ".c.d"],
    ["https://{{x}}/", "c.d"],
    ["https://{{x}}/", "some-value"],
    ["https://a.b/c/{{x}}", "."],
    ["https://a.b/{{x}}?d=1", ".."],
    ["https://a.b/c/{{x}}", ""],
    ["mailto:a@{{x}}", "some-value"],
    ["mailto:a@b.c?%63c={{x}}", "d@e.f,g@h.i"],
    ["https://a.b/r/%2e{{x}}/d", "."],
    ["mailto:a@b.c{{x}}", ".d"],
    ["mailto:{{x}}@b.c", "a@e.f"],
    ["https://a.b/c/{{x}}/d", ".."],
    ["https://a.b/c/.{{x}}?d=1", "."],
    ["mailto:{{x}}", "a@b.c,d@e.f"],
    ["mailto:a@b.c?cc={{x}}", "a@b.c;d@e.f"],
    ["{{x}}", "https://a.b"],
    ["{{x}}", "javascript:alert(1)"],
  ] as const) {
    assert.deepEqual(link(address, x), { html: "<p><a>t</a></p>", warnings: dropped }, address);
  }
});

test("a backslash in an HTML link parts steps as a slash does", () => {
  const html = '<a href="https://a.b\\r\\{{x}}\\d">t</a>';
  assert.equal(render("html", html, { x: ".." }).html, "<a>t</a>");
  assert.notEqual(render("html", html, { x: "1" }).html, "<a>t</a>");
});

test("text that looks like an attribute is no address", () => {
  const html = '<a title=" href=&quot;https://a.b/{{x}}&quot;" href="https://c.d/{{x}}">t</a>';
  assert.match(render("html", html, { x: "1" }).html, /{{x}}.* href="https:\/\/c\.d\/1"/);
});

test("the limit of the HTML and the print budget count the filled text", () => {
  const block = { type: "text", format: "markdown", content: "{{x}}".repeat(50_000) } as const;
  // filled whole, it would hold 500 million characters
  assert.throws(() => renderTextBlock(block, { values: values({ x: "x".repeat(10_000) }) }), {
    code: "text-output-too-large",
  });
  const counted: Record<string, number> = {};
  const budget = { count: (name: string, by: number) => (counted[name] = by) };
  renderTextBlock(
    { type: "text", format: "html", content: "{{x}}" },
    { values: values({ x: "ä<" }), budget: budget as never },
  );
  assert.equal(counted.totalTextBytes, Buffer.byteLength("ä&lt;"));
});
