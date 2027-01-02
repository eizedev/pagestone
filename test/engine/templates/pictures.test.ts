// The pictures of a template, its logo among them (pictures.ts): each file passes the checks of an
// image or an svg block when its folder is read.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BLOCK_LIMITS } from "../../../src/engine/index.ts";
import { markPictures, PictureError, pictureFrom } from "../../../src/engine/templates/pictures.ts";
import { PNG, pngHeader } from "../blocks/helpers.ts";

const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"));
/** A JPEG of its start of image, an APP0 segment and a start of frame of 3 by 2 pixels. */
const JPEG = Buffer.from([
  ...[0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00],
  ...[0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x02, 0x00, 0x03, 0x01, 0x01, 0x11, 0x00],
]);

/** A drawing of four by one. */
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 1"><rect width="4" height="1"/></svg>';

const refused = (content: Uint8Array, message: RegExp) => {
  assert.throws(
    () => pictureFrom(content, BLOCK_LIMITS),
    (error: unknown) => error instanceof PictureError && message.test(error.message),
  );
};

test("a PNG or JPEG file is a picture of its type", () => {
  assert.deepEqual(pictureFrom(bytes(PNG), BLOCK_LIMITS), {
    mediaType: "image/png",
    content: PNG,
  });
  const jpeg = pictureFrom(new Uint8Array(JPEG), BLOCK_LIMITS);
  assert.deepEqual([jpeg.mediaType, jpeg.content], ["image/jpeg", JPEG.toString("base64")]);
});

test("an SVG file is a drawing, also with a byte order mark and an XML declaration", () => {
  for (const start of ["", "\uFEFF", '\n<?xml version="1.0" encoding="UTF-8"?>\n']) {
    const file = new TextEncoder().encode(start + SVG);
    const { mediaType, content } = pictureFrom(file, BLOCK_LIMITS);
    assert.equal(mediaType, "image/svg+xml");
    assert.deepEqual(new Uint8Array(Buffer.from(content, "base64")), file);
  }
});

test("an SVG the check of a drawing refuses is refused with its reason", () => {
  const svg = (inside: string, attributes = 'viewBox="0 0 4 1"') =>
    new TextEncoder().encode(
      `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${inside}</svg>`,
    );
  refused(svg("<script>alert(1)</script>"), /is refused: <script>/);
  refused(svg('<image href="https://example.com/a.png"/>'), /is refused: <image>/);
  refused(svg("", ""), /is refused: no usable viewBox/);
  refused(new TextEncoder().encode("<html></html>"), /is refused: no SVG/);
  refused(new TextEncoder().encode("<svg"), /is refused: not well-formed XML/);
});

test("a file that is no PNG, JPEG or SVG is refused, whatever its name says", () => {
  refused(new TextEncoder().encode("GIF89a"), /no PNG, JPEG or SVG/);
  refused(new Uint8Array(0), /no PNG, JPEG or SVG/);
  // no UTF-8 text
  refused(new Uint8Array([0x3c, 0xff, 0xfe]), /no PNG, JPEG or SVG/);
});

test("a file over the pixel or byte limit of an image block is refused before it is decoded", () => {
  refused(bytes(pngHeader(10_000, 10_000)), /more than 25000000 pixels/);
  refused(bytes(pngHeader(0, 10)), /has no size/);
  const large = new Uint8Array(BLOCK_LIMITS.imageBytes + 1);
  large.set(bytes(PNG));
  refused(large, /more than 10485760 bytes/);
});

test("the limits the renders use apply to a picture too, lowered or raised", () => {
  assert.throws(
    () => pictureFrom(bytes(PNG), { ...BLOCK_LIMITS, imageBytes: 10 }),
    (error: unknown) => error instanceof PictureError && /more than 10 bytes/.test(error.message),
  );
  assert.throws(
    () => pictureFrom(bytes(PNG), { ...BLOCK_LIMITS, imagePixels: 0 }),
    (error: unknown) => error instanceof PictureError && /more than 0 pixels/.test(error.message),
  );
  const large = bytes(pngHeader(10_000, 10_000));
  const raised = { ...BLOCK_LIMITS, imagePixels: 100_000_000 };
  assert.equal(pictureFrom(large, raised).mediaType, "image/png");
  // an SVG has the limit of a drawing, not the one of an image
  const svg = new TextEncoder().encode(SVG);
  assert.ok(pictureFrom(svg, { ...BLOCK_LIMITS, imageBytes: 10 }));
  assert.throws(
    () => pictureFrom(svg, { ...BLOCK_LIMITS, svgBytes: 10 }),
    (error: unknown) =>
      error instanceof PictureError &&
      /more than 10 bytes, the limit of a drawing/.test(error.message),
  );
});

/** The document `{{ mark }}`, `times` over, with `picture` in the place of each mark. */
const placed = (picture: ReturnType<typeof pictureFrom>, times: number, most: number) => {
  const { marks, place } = markPictures({ "a.svg": picture });
  return place((marks["a.svg"] ?? "").repeat(times), most);
};

test("a drawing passes the check again where it goes into the document", () => {
  const drawing = (svg: string) => ({
    mediaType: "image/svg+xml" as const,
    content: Buffer.from(svg).toString("base64"),
  });
  assert.match(placed(drawing(SVG), 1, 10_000) ?? "", /^data:image\/svg\+xml;base64,/);
  // a catalogue made in code may hold one no folder gave
  const script = SVG.replace("<rect", "<script>alert(1)</script><rect");
  assert.throws(
    () => placed(drawing(script), 1, 10_000),
    (error: unknown) => error instanceof Error && error.message.includes("<script>"),
  );
});

test("the pictures count against the limit of the document, each time they stand in it", () => {
  const picture = pictureFrom(bytes(PNG), BLOCK_LIMITS);
  const one = placed(picture, 1, 10_000)?.length ?? 0;
  const marks = 200;
  assert.equal(placed(picture, 3, one * 3 + marks)?.length, one * 3);
  assert.equal(placed(picture, 3, one * 3 - 1), undefined);
});
