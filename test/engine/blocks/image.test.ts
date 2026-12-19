// The image and SVG blocks: a caller's picture or drawing reaches the HTML only as an <img> with a
// data: address, after its type, bytes and pixels are checked, and a drawing after the SVG check.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { budgetCounter, printBudget } from "../../../src/engine/budget.ts";
import {
  renderBlock,
  resolveLocale,
  type BlockContext,
  type ImageBlock,
  type SvgBlock,
} from "../../../src/engine/index.ts";
import { CEILINGS } from "../../../src/engine/settings/ceilings.ts";
import { fails, PNG, pngHeader } from "./helpers.ts";

/** The header of a JPEG: start of image, an APP0 segment, then a frame of `width` by `height`. */
function jpeg(width: number, height: number, frame = 0xc0): string {
  const app0 = [0xff, 0xe0, 0x00, 0x10, ...Buffer.from("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0];
  const sof = [0xff, frame, 0x00, 0x11, 8, height >> 8, height & 255, width >> 8, width & 255, 3];
  const components = [1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  return Buffer.from([0xff, 0xd8, ...app0, ...sof, ...components, 0xff, 0xd9]).toString("base64");
}

const context: BlockContext = { locale: resolveLocale(), data: () => undefined };

const image = (fields: Partial<ImageBlock> = {}, given: Partial<BlockContext> = {}) =>
  renderBlock(
    { type: "image", mediaType: "image/png", content: PNG, alt: "Logo", ...fields },
    { ...context, ...given },
  );

const svg = (content: string, fields: Partial<SvgBlock> = {}) =>
  renderBlock({ type: "svg", content, alt: "Plan", ...fields }, context);

const drawing = (inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 40 20">${inner}</svg>`;

/** The SVG an <img> carries. */
function carried(html: string): string {
  const base64 = /src="data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)"/.exec(html)?.[1] ?? "";
  return Buffer.from(base64, "base64").toString("utf8");
}

suite("image block", () => {
  test("a PNG or JPEG goes in as an <img> with a data: address and its alternative text", () => {
    assert.equal(
      image({ alt: 'A "logo" <b>' }),
      `<div class="ps-image"><img src="data:image/png;base64,${PNG}" alt="A &quot;logo&quot; &lt;b&gt;"></div>`,
    );
    assert.match(image({ mediaType: "image/jpeg", content: jpeg(640, 480) }), /data:image\/jpeg;/);
    // the bytes of a frame inside an APP segment are skipped: the size is the real frame's
    const fake = Buffer.from(jpeg(8, 8), "base64");
    const app = Buffer.from([
      0xff, 0xe1, 0x00, 0x0b, 0xff, 0xc0, 0x00, 0x11, 8, 0xff, 0xff, 0xff, 0xff,
    ]);
    const disguised = Buffer.concat([fake.subarray(0, 2), app, fake.subarray(2)]).toString(
      "base64",
    );
    const big = { mediaType: "image/jpeg" as const, content: disguised };
    assert.match(image(big, { limits: { imagePixels: 64 } }), /<img /);
    // a progressive JPEG has its size in another kind of frame
    assert.match(image({ mediaType: "image/jpeg", content: jpeg(8, 8, 0xc2) }), /<img /);
    assert.match(image({ width: 50 }), /style="width: 50%"/);
  });
});

suite("image block, refused", () => {
  test("a file that is not the type it declares, or no image at all, is refused", () => {
    fails(() => image({ mediaType: "image/jpeg" }), "block-image", "/content");
    fails(() => image({ content: jpeg(8, 8) }), "block-image", "/content");
    const html = Buffer.from("<script>alert(1)</script>").toString("base64");
    fails(() => image({ content: html }), "block-image", "/content");
    fails(() => image({ content: "" }), "block-image", "/content");
    // a JPEG that ends before a frame names its size
    const cut = Buffer.from([0xff, 0xd8, 0xff, 0xd9, 0, 0]).toString("base64");
    fails(() => image({ mediaType: "image/jpeg", content: cut }), "block-image", "/content");
    fails(() => image({ content: pngHeader(0, 10) }), "block-image", "/content");
    // a PNG cut before its header ends, and a JPEG segment whose length cannot be
    const short = Buffer.from(PNG, "base64").subarray(0, 20).toString("base64");
    fails(() => image({ content: short }), "block-image", "/content");
    const zero = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xc0]).toString("base64");
    fails(() => image({ mediaType: "image/jpeg", content: zero }), "block-image", "/content");
  });

  test("only canonical base64 is taken, so nothing else reaches the address", () => {
    for (const content of [`${PNG}"onerror="x`, `${PNG.slice(0, -2)}\n==`, "a===", `${PNG}A`]) {
      fails(() => image({ content }), "block-image", "/content");
    }
  });

  test("the pixels are read from the header and bounded before anything decodes the image", () => {
    fails(() => image({ content: pngHeader(10_000, 10_000) }), "block-too-large", "/content");
    const jpegs = { mediaType: "image/jpeg" as const, content: jpeg(65_535, 65_535) };
    fails(() => image(jpegs), "block-too-large", "/content");
    fails(() => image({}, { limits: { imagePixels: 1 } }), "block-too-large", "/content");
    fails(() => image({}, { limits: { imageBytes: 10 } }), "block-too-large", "/content");
  });

  test("a picture at the ceiling of its bytes makes HTML within the ceiling of a block's", () => {
    // the widest markup a picture takes: a width style and an alt text of a few words
    const bytes = CEILINGS["limits.block.imageBytes"].max;
    const header = Buffer.from(PNG, "base64");
    const content = Buffer.concat([header, Buffer.alloc(bytes - header.length)]).toString("base64");
    const limits = { imageBytes: bytes, outputBytes: CEILINGS["limits.block.outputBytes"].max };
    const html = String(image({ content, width: 100, alt: "A plan of every floor" }, { limits }));
    assert.ok(Buffer.byteLength(html) <= limits.outputBytes, String(Buffer.byteLength(html)));
  });

  test("a width outside 1 to 100 from code that skipped the schema is refused", () => {
    for (const width of [0, 101, 1.5, Number.NaN])
      fails(() => image({ width }), "block-value", "/width");
  });

  test("a media type that is no own reader is refused, not looked up on the prototype", () => {
    const mediaType = "constructor" as ImageBlock["mediaType"];
    fails(() => image({ mediaType }), "block-image", "/content");
  });
});

suite("image block, in the print budget", () => {
  test("the pixels of all images count, read from each header, and one more image fails", () => {
    const budget = budgetCounter(printBudget({ totalImagePixels: 10_000 }));
    const photo = { mediaType: "image/jpeg" as const, content: jpeg(80, 50) };
    image(photo, { budget });
    assert.equal(budget.room("totalImagePixels"), 6_000);
    image({ content: pngHeader(100, 60) }, { budget });
    assert.throws(() => image(photo, { budget }), {
      code: "report-too-large",
      setting: "totalImagePixels",
      limit: 10_000,
      counted: 14_000,
    });
  });

  test("an image over its own pixel limit fails as a block and is not counted", () => {
    const budget = budgetCounter(printBudget({ totalImagePixels: 10_000 }));
    const large = { content: pngHeader(100, 100) };
    fails(
      () => image(large, { budget, limits: { imagePixels: 100 } }),
      "block-too-large",
      "/content",
    );
    assert.equal(budget.room("totalImagePixels"), 10_000);
  });
});

suite("svg block", () => {
  test("a drawing goes in as an <img> with a data: address, its size from its viewBox", () => {
    const html = svg(drawing('<rect width="40" height="20" rx="2"/>'), { width: 30 });
    assert.match(
      html,
      /^<div class="ps-image"><img src="data:image\/svg\+xml;base64,[^"]+" alt="Plan" style="width: 30%"><\/div>$/,
    );
    assert.match(carried(html), /^<svg [^>]*width="40" height="20"/);
    assert.match(carried(html), /<rect width="40" height="20" rx="2"\/>/);
  });

  test("a drawing without a viewBox takes its size from its width and height", () => {
    const html = svg('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="48"/>');
    assert.match(carried(html), /^<svg [^>]*width="96" height="48"/);
  });
});

suite("svg block, from drawing programs", () => {
  test("what drawing programs write beside the drawing is removed, the drawing kept", () => {
    // as Inkscape saves: a declaration, a comment, editor settings, metadata and its namespaces
    const inkscape = svg(`<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!-- Created with Inkscape -->
<svg width="210" height="297" viewBox="0 0 210 297" xmlns="http://www.w3.org/2000/svg" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <sodipodi:namedview id="n" inkscape:zoom="0.7"><inkscape:page x="0" y="0"/></sodipodi:namedview>
  <metadata><rdf:RDF><dc:format>image/svg+xml</dc:format></rdf:RDF></metadata>
  <g inkscape:label="Layer 1"><rect width="50" height="30"/></g>
</svg>`);
    assert.doesNotMatch(carried(inkscape), /Created with|<sodipodi:namedview|<metadata|<rdf:RDF/);
    assert.match(carried(inkscape), /<rect width="50" height="30"\/>/);
    // as Illustrator exports: a DOCTYPE that only names the DTD, and a stylesheet of classes
    const illustrator = svg(`<?xml version="1.0" encoding="utf-8"?>
<!-- Generator: Adobe Illustrator -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50" xml:space="preserve">
<style type="text/css">.st0{opacity:0.5;}</style><rect class="st0" width="80" height="30"/></svg>`);
    assert.match(carried(illustrator), /<style type="text\/css">\.st0\{opacity:0\.5;\}<\/style>/);
  });

  test("CDATA becomes the text it holds, a bare DOCTYPE goes, a local reference stays", () => {
    // a style in a CDATA section, and a DOCTYPE that names nothing, as some programs write them
    const cdata = svg(
      `<!DOCTYPE svg>${drawing("<style><![CDATA[rect{opacity:0.5}a<b]]></style>")}`,
    );
    assert.match(carried(cdata), /<style>rect\{opacity:0\.5\}a&lt;b<\/style>/);
    // a CDATA section that hides markup gives the markup as text, never as elements
    const hidden = svg(drawing("<text><![CDATA[<script>alert(1)</script>]]></text>"));
    assert.match(carried(hidden), /<text>&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/text>/);
    // a reference inside the drawing stays
    assert.match(
      carried(svg(drawing('<defs><rect id="r" width="4" height="4"/></defs><use href="#r"/>'))),
      /<use href="#r"\/>/,
    );
  });
});

suite("svg block, refused", () => {
  test("scripts, HTML, links, event handlers and loaded styles are refused", () => {
    const hostile = [
      "<script>alert(1)</script>",
      '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>',
      '<image href="https://example.com/x.png" width="4" height="4"/>',
      '<use xlink:href="https://example.com/sprite.svg#a"/>',
      '<a href="https://example.com"><text>x</text></a>',
      '<rect width="4" height="4" onload="alert(1)"/>',
      "<style>@import url(https://example.com/x.css);</style>",
      '<rect width="4" height="4" style="fill: url(https://example.com/f)"/>',
      '<set attributeName="fill" to="red"/>',
      // a picture inside the drawing would pass by the image block's checks and pixel limit
      '<image href="data:image/png;base64,iVBORw0KGgo=" width="4" height="4"/>',
      // masks drawn through masks multiply what Chromium draws
      '<mask id="a"><rect/></mask><mask id="b">' +
        '<rect mask="url(#a)"/>'.repeat(9) +
        "</mask>" +
        '<mask id="c">' +
        '<rect mask="URL(#b)"/>'.repeat(9) +
        "</mask>" +
        '<rect mask="url(#c)"/>'.repeat(999),
    ];
    for (const inner of hostile) fails(() => svg(drawing(inner)), "block-image", "/content");
  });

  test("what is not SVG, has no size, or declares entities is refused", () => {
    const cases = [
      "<html><body>x</body></html>",
      '<svg xmlns="http://www.w3.org/2000/svg" width="10%" height="10"/>',
      '<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">&a;</svg>',
      "<svg",
      // a stylesheet instruction, and a DOCTYPE that defines anything, stay and are refused
      `<?xml-stylesheet href="x.css"?>${drawing("")}`,
      `<!DOCTYPE svg PUBLIC "a" "b" [<!ENTITY e "e">]>${drawing("")}`,
    ];
    for (const content of cases) fails(() => svg(content), "block-image", "/content");
  });

  test("the error names the check's reason, never a part of the drawing", () => {
    assert.throws(
      () => svg(drawing('<a href="https://secret.example/token">x</a>')),
      (error: Error) => {
        assert.equal(error.message, "The drawing is refused: <a>.");
        return true;
      },
    );
  });

  test("a drawing over the byte limit is refused before it is parsed", () => {
    const large = drawing(`<text>${"x".repeat(2 * 1024 * 1024)}</text>`);
    fails(() => svg(large), "block-too-large", "/content");
  });
});
