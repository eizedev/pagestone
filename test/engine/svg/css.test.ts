// What CSS a drawing may not hold because the drawing cost cannot follow it: long dash arrays,
// text shadows, custom properties that draw elsewhere, and a base address for its references.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { cpuSince, reason, svg } from "./cases.ts";

suite("what lists a drawing may hold", () => {
  test("a dash array longer than drawings use, or a text shadow, is refused wherever it is", () => {
    const refused = "a dash array longer than drawings use";
    const shadowed = "a text shadow: a filter does the same, and is weighed";
    const dashes = "1 ".repeat(65);
    assert.equal(reason(svg(`<style>.a{stroke-dasharray:${dashes}}</style>`)), refused);
    assert.equal(reason(svg(`<g stroke-dasharray="${dashes}"/>`)), refused);
    assert.equal(reason(svg(`<text style="text-shadow:0 0 1em">a</text>`)), shadowed);
    assert.equal(reason(svg(`<style>g{text-shadow/**/:0 0 1em}</style>`)), shadowed);
    assert.equal(reason(svg(`<text style="text-shadow: none">a</text>`)), "accepted");
    assert.equal(reason(svg(`<style>.a{stroke-dasharray:var(--a) var(--b)}</style>`)), refused);
    assert.equal(reason(svg(`<g stroke-dasharray="${"calc(pi) ".repeat(200)}"/>`)), refused);
    assert.equal(reason(svg(`<text style="-webkit-text-shadow:0 0 1em">a</text>`)), shadowed);
    assert.equal(
      reason(svg(`<style>.a{--a:"/*";stroke-dasharray:${dashes}}.b{--b:"*/"}</style>`)),
      refused,
    );
    assert.equal(reason(svg(`<style>.a{stroke-dasharray/**/:1 /*;*/ ${dashes}}</style>`)), refused);
    const hidden = `a{x:url(#/*);stroke-dasharray:${dashes};y:url(#*/)}`;
    assert.equal(reason(svg(`<style>${hidden}</style>`)), refused);
    const cut = `a:&quot;q&#10;;b:&quot;/*&quot;; stroke-dasharray:${dashes}; c:&quot;*/&quot;`;
    assert.notEqual(reason(svg(`<text style="${cut}">a</text>`)), "accepted");
    assert.equal(reason(svg(`<g stroke-dasharray="${"1 ".repeat(64)}"/>`)), "accepted");
    assert.equal(reason(svg(`<g stroke-dasharray="${"4.2e-05 ".repeat(64)}"/>`)), "accepted");
    const labels = `<text aria-label="Bob's shape(s)" font-family="Bob's Sans">a /* b</text>`;
    assert.equal(reason(svg(`<g id="it's">${labels}</g>`)), "accepted");
    assert.equal(
      reason(svg(`<path style="stroke-dasharray:1, 2 3 /* ${dashes} */"/>`)),
      "accepted",
    );
  });

  test("lists are read in one pass, however the text is built", () => {
    const start = process.cpuUsage();
    for (const filler of ["-", "--x", "(", "(a,", "/*", "'"]) {
      reason(svg(`<style>a{stroke-dasharray:${filler.repeat(500_000 / filler.length)}}</style>`));
    }
    // took minutes when a pattern restarted at every character
    assert.ok(cpuSince(start) < 5000);
  });
});

suite("what a custom property or a base address cannot hide", () => {
  test("a custom property that draws is refused in a stylesheet, wherever it is defined", () => {
    const refused = "a custom property that draws";
    const blurs = "blur(1em) ".repeat(100);
    const taken = "var(--f) ".repeat(100);
    // taken many times in one value, each var() would count as one
    assert.equal(
      reason(svg(`<style>svg{--f:${blurs}}rect{filter:${taken}}</style><rect/>`)),
      refused,
    );
    const layers = "linear-gradient(black, white),".repeat(50);
    assert.equal(reason(svg(`<style>@media all{svg{--m:${layers}}}</style>`)), refused);
    assert.equal(reason(svg("<style>svg{--g:var(--f) var(--f)}</style>")), refused);
    const registered = `@property --f{syntax:'*';inherits:true;initial-value:${blurs}}`;
    assert.equal(reason(svg(`<style>${registered}</style>`)), refused);
    const hidden = `@media all{rect{--m:env(safe-area-inset-top,[;]) ${layers}}}`;
    assert.equal(reason(svg(`<style>${hidden}</style>`)), refused);
    // a font, as Mermaid writes it, draws nothing
    const font = ":root{--font:Inter,sans-serif}text{font-family:var(--font)}";
    assert.equal(reason(svg(`<style>${font}</style><text>a</text>`)), "accepted");
  });

  test("a base address is refused in a diagram and in a drawing", () => {
    const based = svg('<g xml:base="https://example.com/"><use href="#a"/></g><g id="a"/>');
    assert.equal(reason(based), "a link");
  });
});
