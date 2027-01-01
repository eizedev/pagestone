// The SVG check of a diagram and of a caller's drawing, which runs in Node.js on whatever the
// drawing page returned or the caller sent. These are SVGs a taken-over drawing page or a hostile
// caller could send; Mermaid and drawing programs write none of them. A chart takes the same
// cases with its own profile (chart.test.ts).
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { checkDrawing, svgImage, type Profile } from "../../../src/engine/svg/check.ts";
import { PROFILES, reason, refused, svg } from "./cases.ts";

const checkSvg = (xml: string, profile: Profile = "diagram") => checkDrawing(xml, profile);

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
};

/** What Mermaid never writes, so a diagram that holds it is refused; a caller's drawing loses it. */
const EDITOR_TEXT: Record<string, string> = {
  "a comment": svg("<!-- x -->"),
  CDATA: svg("<style><![CDATA[.x{}]]></style>"),
  "an Inkscape element": svg(
    '<sodipodi:namedview xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"/>',
  ),
};

for (const profile of PROFILES) {
  for (const [title, cases] of Object.entries({
    "what a drawing may not hold": MARKUP,
    "what the parser and the page are kept from": PARSER_AND_SIZE,
  })) {
    suite(`${title}, ${profile}`, () => {
      for (const [name, xml] of Object.entries(cases)) {
        test(name, () => {
          refused(xml, profile);
        });
      }
    });
  }
}

suite("what differs between a diagram and a caller's drawing", () => {
  for (const [name, xml] of Object.entries(EDITOR_TEXT)) {
    test(`${name}: refused in a diagram, removed from a drawing`, () => {
      refused(xml, "diagram");
      assert.doesNotMatch(checkSvg(xml, "caller").xml, /<!--|CDATA|namedview/);
    });
  }

  test("a size without a viewBox: refused in a diagram, read in a drawing", () => {
    const xml = svg("").replace('viewBox="0 0 120.5 40"', 'width="38" height="27"');
    assert.equal(reason(xml, "diagram"), "no usable viewBox");
    assert.match(checkSvg(xml, "caller").xml, /width="38" height="27"/);
    // units, and the percentage an image has nothing for, are on the drawing programs' page
    assert.equal(reason(xml.replace('"38"', '"50%"'), "caller"), "no usable viewBox");
  });
});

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

  test("a space inside url() before a fragment, and a refusal that quotes no long name", () => {
    assert.equal(reason(svg('<linearGradient id="a"/><rect fill="url( #a)"/>')), "accepted");
    const long = "x".repeat(1000);
    assert.equal(reason(svg(`<${long}/>`)), "an element a drawing does not take");
  });
});

// A jsdom window per drawing grew the process by about 1.3 MB per drawing, outside the JavaScript
// heap, so a long-running server kept growing (#196); one shared window grows by about 0.1 MB
// until it levels off. The limit lies between the two, far enough from both for another system.
test("many drawings in a row, accepted and refused, keep memory flat", () => {
  const drawings = 400;
  // the first drawing reads the fonts once: that is no growth per drawing
  reason(svg("<text>Warm-up</text>"));
  const before = process.memoryUsage().rss;
  for (let i = 0; i < drawings / 2; i += 1) {
    assert.equal(reason(svg('<rect width="1" height="1"/>')), "accepted");
    assert.equal(
      reason(svg("<script>alert(1)</script>")),
      "<script>, an element a drawing does not take",
    );
  }
  const grown = (process.memoryUsage().rss - before) / 1024 / 1024;
  assert.ok(grown < drawings / 2, `${grown.toFixed(0)} MB for ${String(drawings)} drawings`);
});
