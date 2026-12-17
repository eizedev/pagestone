// The references of a drawing's SVG: what the check refuses because it would multiply what
// Chromium draws, and what drawing programs and Mermaid write that passes.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { checkDrawing } from "../../../src/engine/svg/check.ts";
import { reason, refused, svg } from "./cases.ts";

/** Six levels, each drawing the one below ten times: a million elements from a few kilobytes. */
function nested(target: (id: string, inner: string) => string, reference: (id: string) => string) {
  let defs = target("k0", "<rect/>");
  for (let level = 1; level <= 6; level += 1) {
    defs += target(`k${String(level)}`, reference(`k${String(level - 1)}`).repeat(10));
  }
  return svg(`<defs>${defs}</defs>${reference("k6")}`);
}

/** References that draw more, or lead deeper, than drawings need. */
const REFERENCES: Record<string, string> = {
  // a mask, clip path, marker, pattern or filter image that references another multiplies the same way
  "nested masks": nested(
    (id, inner) => `<mask id="${id}">${inner}</mask>`,
    (id) => `<rect mask="url(#${id})"/>`,
  ),
  "nested masks, the reference in capitals": nested(
    (id, inner) => `<mask id="${id}">${inner}</mask>`,
    (id) => `<rect mask="URL(#${id})"/>`,
  ),
  "nested clip paths": nested(
    (id, inner) => `<clipPath id="${id}">${inner}</clipPath>`,
    (id) => `<rect clip-path="url(#${id})"/>`,
  ),
  "nested markers": nested(
    (id, inner) => `<marker id="${id}">${inner}</marker>`,
    (id) => `<path d="M0 0L1 1" marker-end="url(#${id})"/>`,
  ),
  "nested patterns": nested(
    (id, inner) => `<pattern id="${id}" width="1" height="1">${inner}</pattern>`,
    (id) => `<rect fill="url(#${id})"/>`,
  ),
  "nested filter images": nested(
    (id, inner) =>
      `<g id="${id}">${inner}</g><filter id="f${id}"><feImage href="#${id}"/></filter>`,
    (id) => `<rect filter="url(#f${id})"/>`,
  ),
  "a style rule that applies a large mask to many elements": svg(
    `<style>rect.a { mask: url(#m) }</style><mask id="m">${"<circle r='1'/>".repeat(1000)}</mask>` +
      '<rect class="a"/>'.repeat(100),
  ),
  "a reference the check cannot resolve for sure": svg(
    '<linearGradient id="a;b"/><rect style="fill: url(#a;b)"/>',
  ),
  "a quoted reference to an id with a space": svg(
    '<linearGradient id="a b"/><rect style="fill: url(\'#a b\')"/>',
  ),
  "a reference loop": svg('<g id="g"><use href="#g"/></g>'),
  "references nested deeper than drawings need": svg(
    '<defs><rect id="l0"/>' +
      Array.from(
        { length: 9 },
        (_, level) => `<g id="l${String(level + 1)}"><use href="#l${String(level)}"/></g>`,
      ).join("") +
      '</defs><use href="#l9"/>',
  ),
  "uses that together draw more elements than a drawing may hold": svg(
    `<defs><g id="g">${"<rect/>".repeat(1000)}</g></defs>${'<use xlink:href="#g"/>'.repeat(60)}`,
    'xmlns:xlink="http://www.w3.org/1999/xlink"',
  ),
};

// a marker is drawn at every vertex of its path
const MARKERS = {
  "a marker that filters its content": svg(
    '<filter id="f"><feGaussianBlur stdDeviation="9"/></filter><marker id="m"><circle r="9" filter="url(#f)"/></marker>' +
      '<path d="M0 0L1 1L2 2" marker-mid="url(#m)"/>',
  ),
  "a marker that masks in a style attribute": svg(
    '<mask id="k"><rect/></mask><marker id="m"><circle r="9" style="mask: url(#k)"/></marker>' +
      '<path d="M0 0L1 1L2 2" marker-mid="url(#m)"/>',
  ),
  "a marker drawn at more vertices than a drawing may hold": svg(
    `<marker id="m">${"<circle r='1'/>".repeat(100)}</marker>` +
      `<path d="M0 0${" L1 1".repeat(1000)}" marker-mid="url(#m)"/>`,
  ),
  "a marker on a group, which every path inside inherits": svg(
    '<marker id="m"><circle r="1"/></marker><g marker-mid="url(#m)"><path d="M0 0 L1 1"/></g>',
  ),
  "a marker in the style of a group": svg(
    '<marker id="m"><circle r="1"/></marker><g style="marker-end: url(#m)"><path d="M0 0 L1 1"/></g>',
  ),
  "a marker on a group, behind a comment": svg(
    '<marker id="m"><circle r="1"/></marker><g style="marker-mid/**/: url(#m)"><path d="M0 0 L1 1"/></g>',
  ),
  "a marker on a group, behind a comment a string opens": svg(
    `<marker id="m"><circle r="1"/></marker><g style="font-family: '/*'; marker-mid: url(#m); x: '*/'"><path d="M0 0 L1 1"/></g>`,
  ),
  "a marker on a group, after an at-rule's block": svg(
    '<marker id="m"><circle r="1"/></marker><g style="@x{}marker-mid: url(#m)"><path d="M0 0 L1 1"/></g>',
  ),
  "a marker a path takes from a custom property of its group": svg(
    '<marker id="m"><circle r="1"/></marker><g style="--m: url(#m)"><path d="M0 0 L1 1" marker-mid="var(--m)"/></g>',
  ),
  "a marker from a stylesheet at every vertex": svg(
    `<style>path { marker-mid: url(#m) }</style><marker id="m">${"<circle r='1'/>".repeat(100)}</marker>` +
      `<path d="M0 0${" L1 1".repeat(1000)}"/>`,
  ),
  "a gradient of many stops that fills many elements": svg(
    `<linearGradient id="g">${"<stop/>".repeat(2000)}</linearGradient>` +
      '<rect fill="url(#g)"/>'.repeat(300),
  ),
  "a path in CSS, whose vertices the marker count does not see": svg(
    `<marker id="m"><circle r="1"/></marker><path style="d: path('M0 0 L1 1')" marker-mid="url(#m)"/>`,
  ),
  "gradients chained deeper than drawings need": svg(
    Array.from(
      { length: 9 },
      (_, n) => `<linearGradient id="g${String(n)}" href="#g${String(n + 1)}"/>`,
    ).join("") + '<linearGradient id="g9"/><rect fill="url(#g0)"/>',
  ),
  "a stylesheet that references a large group from every element": svg(
    `<style>rect { clip-path: url(#c) }</style><clipPath id="c">${"<rect/>".repeat(100)}</clipPath>` +
      "<rect/>".repeat(500),
  ),
};

for (const [title, cases] of Object.entries({
  "what references may not multiply": REFERENCES,
  "what a marker or a stylesheet may not multiply": MARKERS,
})) {
  suite(title, () => {
    for (const [name, xml] of Object.entries(cases)) {
      test(name, () => {
        refused(xml);
      });
    }
  });
}

test("a refused reference names its reason", () => {
  assert.equal(
    reason(REFERENCES["nested masks, the reference in capitals"] ?? ""),
    "references that draw too much",
  );
  assert.equal(
    reason(REFERENCES["a reference the check cannot resolve for sure"] ?? ""),
    "a reference the check cannot read",
  );
  assert.equal(reason(REFERENCES["a reference loop"] ?? ""), "a reference loop");
  assert.equal(
    reason(REFERENCES["references nested deeper than drawings need"] ?? ""),
    "references nested too deep",
  );
  assert.equal(
    reason(MARKERS["a marker that filters its content"]),
    "a marker that draws more than shapes",
  );
  assert.equal(
    reason(MARKERS["a marker drawn at more vertices than a drawing may hold"]),
    "references that draw too much",
  );
  assert.equal(
    reason(MARKERS["a marker in the style of a group"]),
    "a marker on an element that is no path",
  );
  assert.equal(
    reason(MARKERS["a marker a path takes from a custom property of its group"]),
    "a custom property that draws",
  );
  assert.equal(
    reason(MARKERS["a marker on a group, after an at-rule's block"]),
    "a style attribute that is more than declarations",
  );
  assert.equal(
    reason(MARKERS["gradients chained deeper than drawings need"]),
    "references nested too deep",
  );
  assert.equal(
    reason(MARKERS["a stylesheet that references a large group from every element"]),
    "references that draw too much",
  );
});

suite("what stays of references", () => {
  test("what drawing programs nest once: a use in a clip path or pattern, a marker in a symbol", () => {
    const XLINK = 'xmlns:xlink="http://www.w3.org/1999/xlink"';
    for (const drawing of [
      '<defs><path id="a" d="M0 0h9v9z"/></defs><clipPath id="b"><use xlink:href="#a"/></clipPath><g clip-path="url(#b)"><rect width="9" height="9"/></g>',
      '<clipPath id="c1"><rect width="5" height="5"/></clipPath><clipPath id="c2"><rect width="9" height="9" clip-path="url(#c1)"/></clipPath><rect width="9" height="9" clip-path="url(#c2)"/>',
      '<defs><marker id="m"><path d="M0 0L1 1"/></marker><symbol id="s"><path d="M0 0L5 5" marker-end="url(#m)"/></symbol></defs><use href="#s"/>',
      '<defs><rect id="r" width="1" height="1"/><pattern id="p" width="2" height="2"><use href="#r"/></pattern></defs><rect fill="url(#p)" width="9" height="9"/>',
      // no marker, as older drawing programs write it on every shape
      '<g marker-start="none"><rect style="fill: red; marker: none" width="9" height="9"/></g>',
      // a marker at the end of a long path is drawn once, as on Mermaid's edges
      `<marker id="m">${"<circle r='1'/>".repeat(100)}</marker>` +
        `<path d="M0 0${" L1 1".repeat(1000)}" marker-end="url(#m)"/>`,
      // a reference to nothing draws nothing, as a drawing program may leave one behind
      '<rect width="9" height="9" fill="url(#gone)" style="stroke: url(#gone2)"/>',
      // a shadow rule that matches a few elements, as Mermaid writes them
      "<style>#d .node rect { filter: drop-shadow(0 0 0 gray) } /* } */</style>" +
        '<g class="node"><rect width="9" height="9"/></g>'.repeat(20),
    ]) {
      assert.doesNotThrow(() => checkDrawing(svg(drawing, XLINK), "diagram"));
    }
  });

  test("an attribute with more references than a call takes, and gradients in many rules", () => {
    const many = `<linearGradient id="a"/><rect style="${"fill: url(#a);".repeat(150_000)}"/>`;
    assert.doesNotThrow(() => checkDrawing(svg(many), "diagram"));
    // as Illustrator writes them: a class per gradient, each element painting with one or two
    const gradients = Array.from(
      { length: 30 },
      (_, n) => `<linearGradient id="g${String(n)}"><stop/><stop/><stop/></linearGradient>`,
    );
    const rules = gradients.map((_, n) => `.c${String(n)} { fill: url(#g${String(n)}) }`);
    const shapes = Array.from(
      { length: 1000 },
      (_, n) => `<path class="c${String(n % 30)}" d="M0 0"/>`,
    );
    const illustrator = `<style>${rules.join("")}</style>${gradients.join("")}${shapes.join("")}`;
    assert.doesNotThrow(() => checkDrawing(svg(illustrator), "diagram"));
  });

  test("gradients that take their stops from another, and a filter with a gradient inside", () => {
    const { xml } = checkDrawing(
      svg(
        '<defs><linearGradient id="a"><stop offset="0"/></linearGradient><linearGradient id="b" href="#a"/>' +
          '<filter id="f"><feFlood flood-color="url(#b)"/></filter></defs>' +
          '<rect width="9" height="9" fill="url(#b)" filter="url(#f)"/>',
      ),
      "diagram",
    );
    assert.match(xml, /href="#a"/);
  });
});
