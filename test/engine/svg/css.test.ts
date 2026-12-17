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
  test("mask layers held in a stylesheet's custom property count for every element", () => {
    const layers = Array.from({ length: 50 }, () => "linear-gradient(black, white)").join(",");
    const rects = "<rect/>".repeat(200);
    assert.equal(
      reason(svg(`<style>svg{--m:${layers}}rect{mask-image:var(--m)}</style>${rects}`)),
      "references that draw too much",
    );
  });

  test("mask layers in an at-rule's custom property, and chains of custom properties, are caught", () => {
    const layers = Array.from({ length: 50 }, () => "linear-gradient(black, white)").join(",");
    const rects = "<rect/>".repeat(200);
    const media = `<style>@media all{svg{--m:${layers}}}rect{mask-image:var(--m)}</style>`;
    assert.equal(reason(svg(media + rects)), "references that draw too much");
    const chain = "--f:blur(1em) blur(1em);--g:var(--f) var(--f)";
    const drawing = "custom property that draws";
    assert.equal(
      reason(svg(`<style>svg{${chain}}rect{filter:var(--g)}</style><rect/>`)),
      `a ${drawing}`,
    );
    assert.equal(reason(svg(`<style>@media all{svg{${chain}}}</style><rect/>`)), `a ${drawing}`);
  });

  test("a base address is refused in a diagram and in a drawing", () => {
    const based = svg('<g xml:base="https://example.com/"><use href="#a"/></g><g id="a"/>');
    assert.equal(reason(based), "a link");
  });
});
