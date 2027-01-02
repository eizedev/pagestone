// The operator's logo: the branding setting `logo` names a PNG, JPEG or SVG file, which a cover shows
// when it sends no logo of its own (blocks/page.ts). The settings read the file before any render and
// again when it changes (settings/operator-files.ts); its bytes pass the checks of an image or an svg
// block here. A wrong file stops only a cover that needs it.
import { BrandingError, BrandingFileError, type Branding } from "./branding.ts";
import type { Logo } from "./schema/types.ts";
import { PictureError, pictureFrom, type PictureLimits } from "./templates/pictures.ts";
import { readAtMost } from "./util/read-file.ts";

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
  limits: PictureLimits,
): Logo {
  try {
    return Object.freeze({ ...pictureFrom(content, limits), alt: branding.name });
  } catch (error) {
    if (!(error instanceof PictureError)) throw error;
    throw new BrandingError("logo", `names a file that cannot be used. ${error.message}`);
  }
}

/**
 * The operator's logo from the file the branding setting `logo` names, or
 * undefined without one. Only a regular file is read, at most the larger limit of the two kinds and
 * one byte more (readAtMost), so a device or a huge file never holds the start up. Throws a
 * BrandingFileError for a file that cannot be read, and a BrandingError, as brandingLogo does, for
 * one that is no usable logo; the message names the setting, not the path.
 */
export async function readBrandingLogo(
  branding: Pick<Branding, "name" | "logo">,
  limits: PictureLimits,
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
