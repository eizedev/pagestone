// What CSS a drawing may not hold because the drawing cost cannot follow it: functions in dash
// arrays, attr(), text shadows, custom properties that draw elsewhere, and a base address for its
// references. And the CSS of the root's box, which it weighs.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { DRAWING_COST } from "../../../src/engine/svg/limits.ts";
import { costOf, cpuSince, reason, svg } from "./cases.ts";

suite("what lists a drawing may hold", () => {
  test("a function in a dash array, or a text shadow, is refused wherever it is", () => {
    const refused = "a function in a dash array";
    const shadowed = "a text shadow: a filter does the same, and is weighed";
    const dashes = "1 calc(2 * 3) ";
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
    // a list of plain numbers is weighed, however long (strokes.test.ts)
    assert.equal(reason(svg(`<g stroke-dasharray="${"1 ".repeat(1_000)}"/>`)), "accepted");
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

suite("what attr() and the root's box cannot hide", () => {
  test("attr() is refused in a style and in an attribute, not in a label", () => {
    // Chromium takes the filters and mask images from the attribute: 200 rects with eight blurs
    // each took 3 s, with eight radial gradients as a mask 9 s and 46 MB of PDF
    const blurs = 'data-f="blur(1em) blur(1em)"';
    assert.equal(
      reason(svg(`<rect ${blurs} style="filter: attr(data-f type(*))"/>`)),
      "attr() in CSS",
    );
    assert.equal(reason(svg(`<rect ${blurs} filter="attr(data-f type(*))"/>`)), "attr() in CSS");
    const sheet = "<style>rect { mask-image: ATTR(data-m type(*)) }</style>";
    assert.equal(reason(svg(sheet)), "attr() in CSS");
    assert.equal(reason(svg('<rect aria-label="see attr()" data-note="attr(x)"/>')), "accepted");
    // a label that names a path or an address loads nothing, and no CSS can read it back
    const labels = `aria-label="C:\\temp" name="A\\B" data-note="url(https://example.com/x)"`;
    assert.equal(reason(svg(`<rect ${labels}/>`)), "accepted");
    assert.equal(reason(svg(`<rect ${labels} fill="attr(data-note url)"/>`)), "attr() in CSS");
    // if() hides a list in its brackets: 200 shadow layers in it took 5.5 s
    const hidden =
      "<style>svg { box-shadow: if(media(width > 0): 0 0 1em red; else: none) }</style>";
    assert.equal(reason(svg(hidden)), "if() in CSS");
    assert.equal(reason(svg('<rect style="fill: IF(style(--x): red)"/>')), "if() in CSS");
    // a name, an id, a class or a comment may say it
    const named = '<text name="if(x)" id="attr(1)" class="if(a)">a</text>';
    assert.equal(reason(svg(`<style>/* if(a) */ rect { fill: red }</style>${named}`)), "accepted");
  });

  test("shadows and images on the root's box are weighed, each layer", () => {
    const { boxLayer: LAYER } = DRAWING_COST;
    const plain = costOf(svg("<style>svg { background-color: white }</style>"));
    const root = (css: string) => costOf(svg(`<style>svg { ${css} }</style>`)) - plain;
    // commas inside a colour separate no layers
    assert.equal(root("box-shadow: 0 0 1em color-mix(in srgb, red, blue), 0 0 2em red"), 2 * LAYER);
    assert.equal(
      root("background: linear-gradient(red, blue), radial-gradient(red, blue)"),
      2 * LAYER,
    );
    assert.equal(root("box-shadow: none"), 0);
    // a rule for every element reaches the root too, a rule for rects does not paint a box
    assert.equal(costOf(svg("<style>* { box-shadow: 0 0 1em red }</style>")) - plain, LAYER);
    assert.equal(costOf(svg("<style>rect { box-shadow: 0 0 1em red }</style>")) - plain, 0);
    // a condition or a selector with a colon hides no shadow behind it
    const shadow = "box-shadow: 0 0 1em red";
    const sheet = (css: string) => costOf(svg(`<style>${css}</style>`)) - plain;
    assert.ok(sheet(`@media (min-width: 0) { svg { ${shadow} } }`) >= LAYER);
    assert.ok(sheet(`@supports (display: block) { svg { ${shadow} } }`) >= LAYER);
    assert.ok(sheet(`svg:not(.x) { ${shadow} }`) >= LAYER);
    assert.ok(sheet(`svg:first-child { -webkit-${shadow} !important }`) >= LAYER);
    assert.ok(sheet(`@layer a { :root { BORDER-IMAGE: linear-gradient(red, blue) 30 } }`) >= LAYER);
    // a custom property could hold any number of layers
    const custom = "<style>svg { --s: 0 0 1em red; box-shadow: var(--s) }</style>";
    assert.equal(reason(svg(custom)), "a shadow from a custom property");
    // 100 blurred shadows are more than a drawing may cost
    const many = Array.from({ length: 100 }, () => "0 0 3em red").join(", ");
    assert.match(reason(svg(`<style>svg { box-shadow: ${many} }</style>`)), /draw too much/);
  });
});
