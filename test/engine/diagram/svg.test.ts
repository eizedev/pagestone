// The check of a diagram's SVG, which runs in Node.js on whatever the drawing page returned. These
// are SVGs a taken-over drawing page could return; Mermaid itself draws none of them.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { DiagramError } from "../../../src/engine/index.ts";
import { checkSvg, svgImage } from "../../../src/engine/diagram/svg.ts";

const svg = (inner: string, attributes = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120.5 40" style="max-width: 50%" ${attributes}>${inner}</svg>`;

const refused = (xml: string) => {
  assert.throws(
    () => checkSvg(xml),
    (error) => error instanceof DiagramError && error.code === "diagram-content",
  );
};

/** Markup an image of a report does not take. */
const MARKUP: Record<string, string> = {
  "a script": svg("<script>alert(1)</script>"),
  "a script in another namespace prefix": svg(
    '<s:script xmlns:s="http://www.w3.org/2000/svg">alert(1)</s:script>',
  ),
  "HTML in a foreignObject": svg(
    '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>',
  ),
  "HTML without a foreignObject": svg('<div xmlns="http://www.w3.org/1999/xhtml">x</div>'),
  "a link": svg('<a href="#x"><text>x</text></a>'),
  "an event handler": svg('<rect width="1" height="1" onclick="alert(1)"/>'),
  "an event handler on the root": svg("", 'onload="alert(1)"'),
  "an image from an address": svg('<image href="https://example.com/x.png"/>'),
  "an xlink to javascript:": svg(
    '<use xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="javascript:alert(1)"/>',
  ),
  "an image from data:": svg('<image href="data:image/png;base64,AAAA"/>'),
  "a style that imports": svg('<style>@import "https://example.com/x.css";</style>'),
  "a style with an outside url()": svg(
    "<style>.x { background: url(https://example.com/x.png) }</style>",
  ),
  "an attribute with an outside url()": svg('<rect fill="url(https://example.com/#p)"/>'),
  animation: svg('<rect width="1" height="1"><set attributeName="fill" to="red"/></rect>'),
  "a root that is not SVG": '<html xmlns="http://www.w3.org/1999/xhtml"></html>',
};

/** What the parser could choke on, or a size no page takes. */
const PARSER_AND_SIZE: Record<string, string> = {
  "XML that is not well-formed": "<svg xmlns='http://www.w3.org/2000/svg'><g></svg>",
  "a DOCTYPE with an entity": `<!DOCTYPE svg [<!ENTITY a "AAA">]>${svg("<text>&a;</text>")}`,
  "a processing instruction": `<?xml-stylesheet href="https://example.com/x.css"?>${svg("")}`,
  "a comment": svg("<!-- x -->"),
  "an escape that spells url()": svg(
    "<style>.x { background: u\\72l(https://example.com/x) }</style>",
  ),
  "an escape in a style attribute": svg('<rect style="fill: u\\72l(https://example.com/x)"/>'),
  "image-set()": svg('<style>.x { background: image-set("https://example.com/x" 1x) }</style>'),
  "nesting deeper than the parser's bound": svg("<g>".repeat(65) + "</g>".repeat(65)),
  "nesting that would stall the parser": svg("<g>".repeat(50_000) + "</g>".repeat(50_000)),
  "more elements than the bound": svg("<rect/>".repeat(50_001)),
  "more attributes on one element than the bound": svg(
    "<rect " + Array.from({ length: 100_000 }, (_, n) => `a${String(n)}="1"`).join(" ") + "/>",
  ),
  "namespace declarations that would stall the parser": svg(
    "<g " +
      Array.from({ length: 100_000 }, (_, n) => `xmlns:p${String(n)}="u:${String(n)}"`).join(" ") +
      "/>",
  ),
  "no viewBox, with a size of its own": svg("").replace(
    'viewBox="0 0 120.5 40"',
    'width="999999999"',
  ),
  "a tall, thin image beyond any page": svg("").replace(
    'viewBox="0 0 120.5 40"',
    'viewBox="0 0 1 60000"',
  ),
  "an area beyond any page": svg("").replace('viewBox="0 0 120.5 40"', 'viewBox="0 0 20000 20000"'),
  CDATA: svg("<style><![CDATA[.x{}]]></style>"),
  "more attributes in all than the bound": svg(
    `<rect ${Array.from({ length: 50 }, (_, n) => `a${String(n)}="1"`).join(" ")}/>`.repeat(2001),
  ),
  "a size beyond any page": svg("").replace('viewBox="0 0 120.5 40"', 'viewBox="0 0 1e999 40"'),
  // each level of uses draws the one below ten times: 10 levels are ten billion elements
  "a use of a use": svg(
    '<defs><rect id="l0" width="1" height="1"/>' +
      Array.from(
        { length: 9 },
        (_, level) =>
          `<g id="l${String(level + 1)}">` + `<use href="#l${String(level)}"/>`.repeat(10) + "</g>",
      ).join("") +
      '</defs><use href="#l9"/>',
  ),
  // a mask, clip path, marker, pattern or filter image that references another multiplies the same way
  "a mask inside a referenced mask": svg(
    '<defs><mask id="a"><rect width="1" height="1"/></mask><mask id="b"><rect width="1" height="1" mask="url(#a)"/></mask></defs><rect width="1" height="1" mask="url(#b)"/>',
  ),
  "a clip path inside a referenced clip path": svg(
    '<defs><clipPath id="a"><rect width="1" height="1"/></clipPath><clipPath id="b"><rect width="1" height="1" clip-path="url(#a)"/></clipPath></defs><rect width="1" height="1" clip-path="url(#b)"/>',
  ),
  "a marker inside a referenced marker": svg(
    '<defs><marker id="a"><rect width="1" height="1"/></marker><marker id="b"><path d="M0 0L1 1" marker-mid="url(#a)"/></marker></defs><path d="M0 0L1 1L2 2" marker-mid="url(#b)"/>',
  ),
  "a pattern inside a referenced pattern": svg(
    '<defs><pattern id="a" width="1" height="1"><rect width="1" height="1"/></pattern><pattern id="b" width="2" height="2"><rect width="2" height="2" fill="url(#a)"/></pattern></defs><rect width="9" height="9" fill="url(#b)"/>',
  ),
  "a filter image of an element that references": svg(
    '<defs><filter id="f"><feImage href="#g"/></filter><g id="g"><rect width="1" height="1" filter="url(#f)"/></g></defs><rect width="1" height="1" filter="url(#f)"/>',
  ),
  "a reference in a stylesheet to an element that references": svg(
    '<style>rect{mask:url(#b)}</style><defs><mask id="a"><circle r="1"/></mask><mask id="b"><circle r="1" mask="url(#a)"/></mask></defs><rect width="1" height="1"/>',
  ),
  "uses that together draw more elements than a drawing may hold": svg(
    `<defs><g id="g">${"<rect/>".repeat(1000)}</g></defs>${'<use xlink:href="#g"/>'.repeat(60)}`,
    'xmlns:xlink="http://www.w3.org/1999/xlink"',
  ),
};

for (const [title, cases] of Object.entries({
  "what a diagram's SVG may not hold": MARKUP,
  "what the parser and the page are kept from": PARSER_AND_SIZE,
})) {
  suite(title, () => {
    for (const [name, xml] of Object.entries(cases)) {
      test(name, () => {
        refused(xml);
      });
    }
  });
}

suite("what stays", () => {
  test("references inside the SVG, styles and text", () => {
    const { xml } = checkSvg(
      svg(
        '<style>#d .node rect { fill: none; stroke-width: 1 }</style><defs><marker id="m"/></defs>' +
          '<path d="M0 0L9 9" marker-end="url(#m)"/><use href="#m"/><text>A &amp; B</text>',
      ),
    );
    assert.match(xml, /marker-end="url\(#m\)"/);
    assert.match(xml, /A &amp; B/);
  });

  test("gradients that take their stops from another, and a filter with a gradient inside", () => {
    const { xml } = checkSvg(
      svg(
        '<defs><linearGradient id="a"><stop offset="0"/></linearGradient><linearGradient id="b" href="#a"/>' +
          '<filter id="f"><feFlood flood-color="url(#b)"/></filter></defs>' +
          '<rect width="9" height="9" fill="url(#b)" filter="url(#f)"/>',
      ),
    );
    assert.match(xml, /href="#a"/);
  });

  test("nesting and an element count within the bounds, also with > in quoted values", () => {
    const deep = "<g>".repeat(63) + '<rect data-x="a>b"/>' + "</g>".repeat(63);
    assert.match(checkSvg(svg(deep)).xml, /<rect/);
  });

  test("64 attributes on an element pass, and = in a quoted value is no attribute", () => {
    const attributes = Array.from({ length: 63 }, (_, n) => `a${String(n)}="x=y=z"`).join(" ");
    assert.match(checkSvg(svg(`<rect ${attributes}/>`)).xml, /a62="x=y=z"/);
  });

  test("the image takes its size from the viewBox, not from Mermaid's style", () => {
    const { xml } = checkSvg(svg(""));
    assert.match(xml, /width="121"/);
    assert.match(xml, /height="40"/);
    assert.doesNotMatch(xml, /max-width/);
  });

  test("the title is the alternative text, escaped, and the SVG goes in as data:", () => {
    const html = svgImage(checkSvg(svg('<title>Flow "A" &lt;b&gt;</title>')));
    assert.match(html, /^<img src="data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+" alt="[^"<>]*">$/);
    assert.match(html, /alt="Flow &quot;A&quot; &lt;b&gt;"/);
  });
});
