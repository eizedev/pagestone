// The operator's logo: the file the branding setting `logo` names passes the checks of an image
// block before any render, and becomes a picture with the branding's name as its alternative text.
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

test("a file that is no PNG or JPEG is refused, whatever its name says", () => {
  refused(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"), /no PNG or JPEG/);
  refused(new Uint8Array(0), /no PNG or JPEG/);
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
    () => brandingLogo(bytes(PNG), ACME, { imageBytes: 10, imagePixels: BLOCK_LIMITS.imagePixels }),
    (error: unknown) => error instanceof BrandingError && /more than 10 bytes/.test(error.message),
  );
  assert.throws(
    () => brandingLogo(bytes(PNG), ACME, { imageBytes: BLOCK_LIMITS.imageBytes, imagePixels: 0 }),
    (error: unknown) => error instanceof BrandingError && error.setting === "logo",
  );
  const large = bytes(pngHeader(10_000, 10_000));
  const raised = { imageBytes: BLOCK_LIMITS.imageBytes, imagePixels: 100_000_000 };
  assert.equal(brandingLogo(large, ACME, raised).mediaType, "image/png");
});

test("the limits are required", () => {
  // a type check only: tsc (npm run types) fails on this unused directive once `limits` is optional
  // again, so no caller checks the logo against BLOCK_LIMITS while its operator set others
  const leftOut = () =>
    // @ts-expect-error -- the limits are required
    brandingLogo(bytes(PNG), ACME);
  assert.equal(typeof leftOut, "function");
});
