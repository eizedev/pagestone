// The operator's logo: the branding setting `logo` names a PNG, JPEG or SVG file, which a cover shows
// when it sends no logo of its own (blocks/page.ts). An interface reads the file once, at its
// start, and gives the bytes here; they pass the checks of an image or an svg block before any
// render, so a wrong file stops the interface at once, not the first report with a cover.
import { isUtf8 } from "node:buffer";
import { BlockError, type BlockLimits } from "./blocks/limits.ts";
import { rasterSize, rasterTypeOf } from "./blocks/image/raster.ts";
import { BrandingError, BrandingFileError, type Branding } from "./branding.ts";
import type { Logo } from "./schema/types.ts";
import { checkDrawing } from "./svg/check.ts";
import { SvgRefusal } from "./svg/refusal.ts";
import { readAtMost } from "./util/read-file.ts";

/** The limits of a logo's file: those of an image block for a PNG or JPEG, of an svg block for an SVG. */
type LogoLimits = Pick<BlockLimits, "imageBytes" | "imagePixels" | "svgBytes">;

/** Whether a file is meant as SVG: UTF-8 text that starts with a tag, after a byte order mark and spaces. */
const startsSvg = (bytes: Buffer): boolean =>
  /^\uFEFF?\s*</.test(bytes.toString("utf8", 0, 1024)) && isUtf8(bytes);

/** The kind of a logo's file, from its content, or undefined for any other file. */
const logoType = (bytes: Buffer): Logo["mediaType"] | undefined =>
  rasterTypeOf(bytes) ?? (startsSvg(bytes) ? "image/svg+xml" : undefined);

/** Throws the reason the file cannot be a logo: over a limit of its kind, or refused by its check. */
function checkLogo(
  bytes: Buffer,
  mediaType: Logo["mediaType"] | undefined,
  limits: LogoLimits,
): asserts mediaType is Logo["mediaType"] {
  const drawing = mediaType === "image/svg+xml";
  const most = drawing ? limits.svgBytes : limits.imageBytes;
  if (bytes.length > most) {
    const kind = drawing ? "a drawing" : "an image";
    throw new BrandingError(
      "logo",
      `names a file of more than ${String(most)} bytes, the limit of ${kind}.`,
    );
  }
  if (mediaType === undefined) throw new BrandingError("logo", "names no PNG, JPEG or SVG file.");
  try {
    if (drawing) checkDrawing(new TextDecoder().decode(bytes), "logo");
    else rasterSize(bytes, mediaType, limits.imagePixels);
  } catch (error) {
    if (!(error instanceof BlockError || error instanceof SvgRefusal)) throw error;
    const why = error instanceof SvgRefusal ? `${error.reason}.` : error.message;
    throw new BrandingError("logo", `names a file that is refused: ${why}`);
  }
}

/**
 * The operator's logo as a picture or a drawing, from the bytes of the file the branding setting
 * `logo` names. Its alternative text is the branding's name. Throws a BrandingError for a file that
 * is no PNG, JPEG or SVG, is over the limits of its kind, or that the SVG check refuses: `limits`,
 * the ones the renders use, so a logo that passes here passes every cover. They have no default, so
 * no caller checks the logo against BLOCK_LIMITS when its operator set others.
 */
export function brandingLogo(
  content: Uint8Array,
  branding: Pick<Branding, "name">,
  limits: LogoLimits,
): Logo {
  const bytes = Buffer.from(content.buffer, content.byteOffset, content.byteLength);
  const mediaType = logoType(bytes);
  checkLogo(bytes, mediaType, limits);
  return Object.freeze({ mediaType, content: bytes.toString("base64"), alt: branding.name });
}

/**
 * The operator's logo from the file the branding setting `logo` names, read once at a start, or
 * undefined without one. Only a regular file is read, at most the larger limit of the two kinds and
 * one byte more (readAtMost), so a device or a huge file never holds the start up. Throws a
 * BrandingFileError for a file that cannot be read, and a BrandingError, as brandingLogo does, for
 * one that is no usable logo; the message names the setting, not the path.
 */
export async function readBrandingLogo(
  branding: Pick<Branding, "name" | "logo">,
  limits: LogoLimits,
): Promise<Logo | undefined> {
  if (branding.logo === null) return undefined;
  let content: Uint8Array;
  try {
    content = await readAtMost(branding.logo, Math.max(limits.imageBytes, limits.svgBytes) + 1);
  } catch (error) {
    throw new BrandingFileError("logo", "names a file that cannot be read as a regular file.", {
      cause: error,
    });
  }
  return brandingLogo(content, branding, limits);
}
