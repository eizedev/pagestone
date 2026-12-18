// The operator's logo: the branding setting `logo` names a PNG or JPEG file, which a cover shows
// when it sends no logo of its own (blocks/page.ts). An interface reads the file once, at its
// start, and gives the bytes here; they pass the checks of an image block before any render, so a
// wrong file stops the interface at once, not the first report with a cover.
import { constants } from "node:fs";
import { open, stat } from "node:fs/promises";
import { BlockError, type BlockLimits } from "./blocks/limits.ts";
import { rasterSize, rasterTypeOf } from "./blocks/image/raster.ts";
import { BrandingError, BrandingFileError, type Branding } from "./branding.ts";
import type { Picture } from "./schema/types.ts";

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

// O_NONBLOCK: a file swapped for a named pipe after the check below opens without waiting for a
// writer, and the handle's own check refuses it. Windows has no such flag.
const OPEN_FLAGS =
  process.platform === "win32" ? constants.O_RDONLY : constants.O_RDONLY | constants.O_NONBLOCK;

/**
 * The operator's logo from the file the branding setting `logo` names, read once at a start, or
 * undefined without one. Only a regular file is read, at most the image limit and one byte more,
 * so a device or a huge file never holds the start up. Throws a BrandingFileError for a file that
 * cannot be read, and a BrandingError, as brandingLogo does, for one that is no usable picture; the
 * message names the setting, not the path.
 */
export async function readBrandingLogo(
  branding: Pick<Branding, "name" | "logo">,
  limits: Pick<BlockLimits, "imageBytes" | "imagePixels">,
): Promise<Picture | undefined> {
  if (branding.logo === null) return undefined;
  let content: Uint8Array;
  try {
    // checked before it is opened, as opening a named pipe waits for a writer
    if (!(await stat(branding.logo)).isFile()) throw new Error("not a regular file");
    const handle = await open(branding.logo, OPEN_FLAGS);
    try {
      const stats = await handle.stat();
      if (!stats.isFile()) throw new Error("not a regular file");
      // no larger than the file: a high image limit allocates nothing it does not need
      const buffer = new Uint8Array(Math.min(stats.size, limits.imageBytes) + 1);
      let size = 0;
      for (;;) {
        const { bytesRead } = await handle.read(buffer, size, buffer.length - size);
        if (bytesRead === 0) break;
        size += bytesRead;
        if (size === buffer.length) break;
      }
      content = buffer.subarray(0, size);
    } finally {
      await handle.close();
    }
  } catch (error) {
    throw new BrandingFileError("logo", "names a file that cannot be read as a regular file.", {
      cause: error,
    });
  }
  return brandingLogo(content, branding, limits);
}
