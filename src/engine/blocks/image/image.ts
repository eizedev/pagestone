// The image and SVG blocks as HTML. A caller's image or drawing reaches the report only as an <img>
// with a `data:` address, never inline: an image runs no script, loads nothing and keeps its styles
// to itself. Before that, each is checked. A raster image, also a cover's logo (page.ts), must be
// the PNG or JPEG it declares, within the byte and pixel limits read from its header; its bytes are
// written out again, so the address holds nothing but canonical base64. A drawing passes the SVG
// check with the caller's profile (svg/check.ts). A picture's pixels and bytes, and a drawing's
// cost and bytes, count against the report's print budget.
import { markup, type Html } from "../../html/html.ts";
import type { ImageBlock, Picture, SvgBlock } from "../../schema/types.ts";
import { checkDrawing, svgAddress, type CheckedSvg } from "../../svg/check.ts";
import { SvgRefusal } from "../../svg/refusal.ts";
import { utf8Bytes } from "../../text/limits.ts";
import type { BlockContext } from "../context.ts";
import { BLOCK_LIMITS, BlockError, base64Length, overBlock, type BlockLimits } from "../limits.ts";
import { rasterSize } from "./raster.ts";

/** Base64 as JSON carries it: the standard alphabet, padded, with no line breaks. */
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

const tooLarge = (what: "image" | "drawing", limit: number) =>
  overBlock(
    `The ${what} is larger than ${String(limit)} bytes.`,
    what === "image" ? "imageBytes" : "svgBytes",
    limit,
    [`Send a smaller ${what}`],
    "/content",
  );

/** The <img> of a checked `data:` address, at `width` percent of the room it has, if given. */
function placed(source: string, alt: string, width: number | undefined): Html {
  if (width === undefined)
    return markup`<div class="ps-image"><img src="${source}" alt="${alt}"></div>`;
  // a number from 1 to 100, checked here, is the one value written into the style
  if (!Number.isInteger(width) || width < 1 || width > 100) {
    throw new BlockError("block-value", "The width is not a whole number from 1 to 100.", "/width");
  }
  return markup`<div class="ps-image"><img src="${source}" alt="${alt}" style="width: ${width}%"></div>`;
}

const limitsOf = (context: BlockContext): BlockLimits => ({ ...BLOCK_LIMITS, ...context.limits });

/**
 * The checked `data:` address of a picture: an image block's, or a cover's logo. Its pixels and
 * bytes count against the report's print budget; that it is an image, its caller counts
 * (render.ts).
 */
export function pictureAddress(picture: Picture, context: BlockContext): string {
  const limits = limitsOf(context);
  // the length is checked before the text is decoded, the bytes again after
  if (picture.content.length > base64Length(limits.imageBytes))
    throw tooLarge("image", limits.imageBytes);
  if (picture.content.length % 4 !== 0 || !BASE64.test(picture.content)) {
    throw new BlockError("block-image", "The image is not base64.", "/content");
  }
  const bytes = Buffer.from(picture.content, "base64");
  if (bytes.length > limits.imageBytes) throw tooLarge("image", limits.imageBytes);
  const size = rasterSize(bytes, picture.mediaType, limits.imagePixels);
  // the pixels of all images together, from the header, before Chromium decodes any of them
  context.budget?.count("totalImagePixels", size.width * size.height);
  context.budget?.count("totalImageBytes", bytes.length);
  return `data:${picture.mediaType};base64,${bytes.toString("base64")}`;
}

export function renderImage(block: ImageBlock, context: BlockContext): Html {
  return placed(pictureAddress(block, context), block.alt, block.width);
}

export function renderSvg(block: SvgBlock, context: BlockContext): Html {
  const limits = limitsOf(context);
  const bytes = utf8Bytes(block.content);
  if (bytes > limits.svgBytes) throw tooLarge("drawing", limits.svgBytes);
  // the bytes of all drawings together, before the check, whose time grows with them
  context.budget?.count("totalSvgBytes", bytes);
  let svg: CheckedSvg;
  try {
    svg = checkDrawing(block.content, "caller");
  } catch (error) {
    if (!(error instanceof SvgRefusal)) throw error;
    // the reason is in the check's own words, quoting at most a short, plain element name
    const message = `The drawing is refused: ${error.reason}.`;
    throw new BlockError("block-image", message, "/content");
  }
  context.budget?.count("drawingCost", svg.cost);
  return placed(svgAddress(svg.xml), block.alt, block.width);
}
