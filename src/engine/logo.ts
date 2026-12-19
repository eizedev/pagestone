// The operator's logo: the branding setting `logo` names a PNG or JPEG file, which a cover shows
// when it sends no logo of its own (blocks/page.ts). An interface reads the file once, at its
// start, and gives the bytes here; they pass the checks of an image block before any render, so a
// wrong file stops the interface at once, not the first report with a cover.
import { BlockError, type BlockLimits } from "./blocks/limits.ts";
import { rasterSize, rasterTypeOf } from "./blocks/image/raster.ts";
import { BrandingError, BrandingFileError, type Branding } from "./branding.ts";
import type { Picture } from "./schema/types.ts";
import { readAtMost } from "./util/read-file.ts";

/**
 * The operator's logo as a picture, from the bytes of the file the branding setting `logo` names.
 * Its alternative text is the branding's name. Throws a BrandingError for a file that is no PNG
 * or JPEG, or is over the byte or pixel limit of an image block: `limits`, the ones the renders
 * use, so a logo that passes here passes every cover. They have no default, so no caller checks
 * the logo against BLOCK_LIMITS when its operator set others.
 */
export function brandingLogo(
  content: Uint8Array,
  branding: Pick<Branding, "name">,
  limits: Pick<BlockLimits, "imageBytes" | "imagePixels">,
): Picture {
  const bytes = Buffer.from(content.buffer, content.byteOffset, content.byteLength);
  if (bytes.length > limits.imageBytes) {
    throw new BrandingError(
      "logo",
      `names a file of more than ${String(limits.imageBytes)} bytes, the limit of an image.`,
    );
  }
  const mediaType = rasterTypeOf(bytes);
  if (mediaType === undefined) throw new BrandingError("logo", "names no PNG or JPEG file.");
  try {
    rasterSize(bytes, mediaType, limits.imagePixels);
  } catch (error) {
    if (!(error instanceof BlockError)) throw error;
    throw new BrandingError("logo", `names a file that is refused: ${error.message}`);
  }
  return Object.freeze({ mediaType, content: bytes.toString("base64"), alt: branding.name });
}

/**
 * The operator's logo from the file the branding setting `logo` names, read once at a start, or
 * undefined without one. Only a regular file is read, at most the image limit and one byte more
 * (readAtMost), so a device or a huge file never holds the start up. Throws a BrandingFileError
 * for a file that cannot be read, and a BrandingError, as brandingLogo does, for one that is no
 * usable picture; the message names the setting, not the path.
 */
export async function readBrandingLogo(
  branding: Pick<Branding, "name" | "logo">,
  limits: Pick<BlockLimits, "imageBytes" | "imagePixels">,
): Promise<Picture | undefined> {
  if (branding.logo === null) return undefined;
  let content: Uint8Array;
  try {
    content = await readAtMost(branding.logo, limits.imageBytes + 1);
  } catch (error) {
    throw new BrandingFileError("logo", "names a file that cannot be read as a regular file.", {
      cause: error,
    });
  }
  return brandingLogo(content, branding, limits);
}
