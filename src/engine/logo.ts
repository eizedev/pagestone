// The operator's logo: the branding setting `logo` names a PNG or JPEG file, which a cover shows
// when it sends no logo of its own (blocks/page.ts). An interface reads the file once, at its
// start, and gives the bytes here; they pass the checks of an image block before any render, so a
// wrong file stops the interface at once, not the first report with a cover.
import { BLOCK_LIMITS, BlockError } from "./blocks/limits.ts";
import { rasterSize, type RasterType } from "./blocks/image/raster.ts";
import { BrandingError, type Branding } from "./branding.ts";
import type { Picture } from "./schema/types.ts";

/** The type of a file from its first bytes: a PNG's signature or a JPEG's start of image. */
function typeOf(bytes: Buffer): RasterType | undefined {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return undefined;
}

/**
 * The operator's logo as a picture, from the bytes of the file the branding setting `logo` names.
 * Its alternative text is the branding's name. Throws a BrandingError for a file that is no PNG
 * or JPEG, or is over the byte or pixel limit of an image block (BLOCK_LIMITS).
 */
export function brandingLogo(content: Uint8Array, branding: Pick<Branding, "name">): Picture {
  const bytes = Buffer.from(content.buffer, content.byteOffset, content.byteLength);
  if (bytes.length > BLOCK_LIMITS.imageBytes) {
    throw new BrandingError(
      "logo",
      `names a file of more than ${String(BLOCK_LIMITS.imageBytes)} bytes, the limit of an image.`,
    );
  }
  const mediaType = typeOf(bytes);
  if (mediaType === undefined) throw new BrandingError("logo", "names no PNG or JPEG file.");
  try {
    rasterSize(bytes, mediaType, BLOCK_LIMITS.imagePixels);
  } catch (error) {
    if (!(error instanceof BlockError)) throw error;
    throw new BrandingError("logo", `names a file that is refused: ${error.message}`);
  }
  return Object.freeze({ mediaType, content: bytes.toString("base64"), alt: branding.name });
}
