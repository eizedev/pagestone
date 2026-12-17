// The chart's profile of the SVG check alone, on SVG no renderer would write: every element and
// attribute outside the allowlist goes, every value outside its form goes, and ids and references
// to them get the prefix. What no list can drop, the parser's bounds and the cost, is refused.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { sanitiseSvg } from "../../../src/engine/svg/chart.ts";
import { SvgRefusal } from "../../../src/engine/svg/refusal.ts";
import { elements } from "../charts/svg-tree.ts";

const wrap = (inner: string) => `<svg width="10" height="10" viewBox="0 0 10 10">${inner}</svg>`;
const clean = (inner: string) => sanitiseSvg(wrap(inner), "c");

suite("svg sanitiser", () => {
  const dropped: Record<string, string> = {
    link: '<a href="https://example.com/"><text>x</text></a>',
    image: '<image href="https://example.com/x.png" width="5" height="5"></image>',
    use: '<use href="#a"></use>',
    script: "<script>alert(1)</script>",
    style: "<style>text{fill:url(https://example.com/x)}</style>",
    "foreign object": "<foreignObject><div>x</div></foreignObject>",
    animation:
      '<rect width="1" height="1"><set attributeName="fill" to="url(https://example.com)"></set></rect>',
  };
  for (const [name, inner] of Object.entries(dropped)) {
    test(`drops ${name}`, () => {
      const tags = elements(clean(inner)).map((element) => element.tag);
      for (const tag of tags) assert.ok(["svg", "text", "rect"].includes(tag), tag);
    });
  }

  test("drops attributes and values outside their form", () => {
    const svg = clean(
      '<rect width="1" height="1" onclick="alert(1)" class="x" data-x="1" ' +
        'fill="url(https://example.com/x)" stroke="red;x" opacity="url(#zr0-a)" ' +
        'transform="url(#a)" style="background:url(https://example.com)"></rect>' +
        '<text id="zr0-a b" x="url(#zr0-a)" style="font-family:\'Inter\', sans-serif">t</text>',
    );
    const [rect, text] = elements(svg).slice(1);
    assert.deepEqual(Object.keys(rect?.attrs ?? {}).sort(), ["height", "width"]);
    assert.deepEqual(Object.keys(text?.attrs ?? {}), ["style"]);
  });

  test("prefixes ids and the references to them", () => {
    const svg = clean(
      '<defs><clipPath id="zr7-c0"><rect width="1" height="1"></rect></clipPath></defs>' +
        '<g clip-path="url(#zr7-c0)"><rect width="1" height="1" fill="url(#zr7-g1)"></rect></g>',
    );
    const found = elements(svg);
    assert.equal(found.find((e) => e.tag === "clipPath")?.attrs.id, "c-c0");
    assert.equal(found.find((e) => e.tag === "g")?.attrs["clip-path"], "url(#c-c0)");
    assert.equal(found.at(-1)?.attrs.fill, "url(#c-g1)");
  });
});

suite("svg sanitiser, refused", () => {
  test("refuses what the parser and the cost are kept from, as for a drawing", () => {
    for (const inner of [
      "<g>".repeat(65) + "</g>".repeat(65),
      "<rect></rect>".repeat(50_001),
      // what stays is weighed: a gradient of many stops on many elements
      `<defs><linearGradient id="zr0-g">${"<stop></stop>".repeat(2000)}</linearGradient></defs>` +
        '<rect fill="url(#zr0-g)"></rect>'.repeat(300),
    ]) {
      assert.throws(() => clean(inner), SvgRefusal);
    }
    // what comes back beside the root counts with it
    for (const inner of ["<g></g>".repeat(50_001)]) {
      assert.throws(() => sanitiseSvg(`${wrap("")}<svg>${inner}</svg>`, "c"), SvgRefusal);
    }
  });
});
