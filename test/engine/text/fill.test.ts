// Named values in a text block: they go in after the text is parsed and sanitised, so none is read
// as Markdown or HTML, none adds to a link's address, and the limits count what they make.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fillHtml } from "../../../src/engine/text/fill.ts";
import { filledAddress } from "../../../src/engine/text/filled-address.ts";
import { renderTextBlock, type TextFormat } from "../../../src/engine/text/text-block.ts";
import type { FilledValues } from "../../../src/engine/values/fill.ts";
import type { RenderWarning } from "../../../src/engine/warnings.ts";

/** The most characters of an address with its values, as docs/concepts/values.md says. */
const FILLED_ADDRESS = 8192;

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

test("a placeholder wrapped over two lines is one, and an empty line parts it", () => {
  assert.equal(render("markdown", "a {{\nx }} b", { x: "1" }).html, "<p>a 1 b</p>");
  assert.equal(render("html", "<p>{{ x\r\n }}</p>", { x: "1" }).html, "<p>1</p>");
  assert.equal(render("markdown", "{{\n\nx }}", { x: "1" }).html, "<p>{{</p>\n<p>x }}</p>");
});

test("a link lost to a value is told apart from one the report wrote wrong", () => {
  const text = "[a](http://a.b) [b](https://a.b{{x}}) [c](https://{{x}}/)";
  assert.deepEqual(render("markdown", text, { x: ".c.d" }).warnings, [
    "The text left out 1 link address that a report does not print; the rest of it prints. " +
      "The text left out 2 link addresses with double braces: a named value would break or redirect them or make them too long, or the braces hold no name. The text of these links prints.",
  ]);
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
    "The text left out 1 link address with double braces: a named value would break or redirect it or make it too long, or the braces hold no name. The text of the link prints.",
  ];
  for (const [address, x] of [
    ["https://{{x}}/", "a/b"],
    ["https://a.b{{x}}", "@c.d"],
    ["https://a.b{{x}}", ".c.d"],
    ["https://{{x}}/", "c.d"],
    ["https://{{x}}/", "some-value"],
    ["https://a.b/c/{{x}}", "."],
    ["https://a.b/{{x}}?d=1", ".."],
    ["https://a.b/c/{{x}}", ""],
    ["https://a.b/t/{{x}}/close", ""],
    ["https://{{x}}@a.b/", "c"],
    ["https://a.b/?q={{x}}", "x".repeat(FILLED_ADDRESS)],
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

test("a mail field a value would name is dropped, whatever the value", () => {
  assert.deepEqual(link("mailto:a@b.c?{{x}}=1", "attach"), {
    html: "<p><a>t</a></p>",
    warnings: [
      "The text left out 1 link address that a report does not print; the rest of it prints.",
    ],
  });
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

test("an address is read only up to its limit, and not at all with a value in its host", () => {
  const long = values({ x: "\u00e9".repeat(10_000) });
  const read = (address: string) => filledAddress(address, long)?.read;
  assert.equal(read("https://{{x}}/{{x}}"), 0);
  assert.equal(read("https:\\\\a.{{ x }}"), 0);
  assert.equal(read(`https://a.b/${"{{x}}".repeat(17)}`), FILLED_ADDRESS);
  const length = "https://a.b/?q=".length + FILLED_ADDRESS / 2;
  const half = values({ x: "x".repeat(FILLED_ADDRESS / 2) });
  assert.equal(filledAddress("https://a.b/?q={{x}}", half)?.read, length);
});

test("an address that is dropped counts against the limits as one that prints", () => {
  const link = '<a href="https://a.b/{{x}}/../{{x}}">t</a>';
  const given = values({ x: "" });
  const one = fillHtml('<a href="https://a.b/{{x}}/d">t</a>', given, 1_000);
  assert.deepEqual([one.html, one.links], ["<a>t</a>", 1]);
  assert.equal(one.bytes, "<a>t</a>".length + "https://a.b//d".length);
  const long = values({ x: "x".repeat(FILLED_ADDRESS) });
  assert.throws(() => fillHtml(link.repeat(200), long, 1024 * 1024), {
    code: "text-output-too-large",
  });
  const counted: Record<string, number> = {};
  const budget = { count: (name: string, by: number) => (counted[name] = by) };
  const content = link.repeat(50);
  renderTextBlock(
    { type: "text", format: "html", content },
    { values: long, budget: budget as never },
  );
  assert.ok((counted.totalTextBytes ?? 0) > 50 * FILLED_ADDRESS);
  // a placeholder that prints nothing was read as well
  const empty = "{{x}}".repeat(1_000);
  renderTextBlock(
    { type: "text", format: "html", content: empty },
    { values: given, budget: budget as never },
  );
  assert.equal(counted.totalTextBytes, empty.length);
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
