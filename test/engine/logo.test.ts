// The operator's logo: the file the branding setting `logo` names passes the checks of an image or an
// svg block before any render, and becomes a picture with the branding's name as its alternative
// text.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BLOCK_LIMITS, BrandingError, brandingLogo } from "../../src/engine/index.ts";
import { PNG, pngHeader } from "./blocks/helpers.ts";

const ACME = { name: "Acme Reports" };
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
    () => brandingLogo(content, ACME, BLOCK_LIMITS),
    (error: unknown) =>
      error instanceof BrandingError && error.setting === "logo" && message.test(error.message),
  );
};

test("a PNG or JPEG file is a picture of its type, named after the branding", () => {
  assert.deepEqual(brandingLogo(bytes(PNG), ACME, BLOCK_LIMITS), {
    mediaType: "image/png",
    content: PNG,
    alt: "Acme Reports",
  });
  const jpeg = brandingLogo(new Uint8Array(JPEG), ACME, BLOCK_LIMITS);
  assert.deepEqual([jpeg.mediaType, jpeg.content], ["image/jpeg", JPEG.toString("base64")]);
});

test("an SVG file is a drawing, also with a byte order mark and an XML declaration", () => {
  for (const start of ["", "\uFEFF", '\n<?xml version="1.0" encoding="UTF-8"?>\n']) {
    const file = new TextEncoder().encode(start + SVG);
    const { mediaType, content } = brandingLogo(file, ACME, BLOCK_LIMITS);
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

test("the limits the renders use apply to the logo too, lowered or raised", () => {
  assert.throws(
    () => brandingLogo(bytes(PNG), ACME, { ...BLOCK_LIMITS, imageBytes: 10 }),
    (error: unknown) => error instanceof BrandingError && /more than 10 bytes/.test(error.message),
  );
  assert.throws(
    () => brandingLogo(bytes(PNG), ACME, { ...BLOCK_LIMITS, imagePixels: 0 }),
    (error: unknown) => error instanceof BrandingError && error.setting === "logo",
  );
  const large = bytes(pngHeader(10_000, 10_000));
  const raised = { ...BLOCK_LIMITS, imagePixels: 100_000_000 };
  assert.equal(brandingLogo(large, ACME, raised).mediaType, "image/png");
  // an SVG has the limit of a drawing, not the one of an image
  const svg = new TextEncoder().encode(SVG);
  assert.ok(brandingLogo(svg, ACME, { ...BLOCK_LIMITS, imageBytes: 10 }));
  assert.throws(
    () => brandingLogo(svg, ACME, { ...BLOCK_LIMITS, svgBytes: 10 }),
    (error: unknown) =>
      error instanceof BrandingError &&
      /more than 10 bytes, the limit of a drawing/.test(error.message),
  );
});

test("the limits are required", () => {
  // a type check only: tsc (npm run types) fails on this unused directive once `limits` is optional
  // again, so no caller checks the logo against BLOCK_LIMITS while its operator set others
  const leftOut = () =>
    // @ts-expect-error -- the limits are required
    brandingLogo(bytes(PNG), ACME);
  assert.equal(typeof leftOut, "function");
});
