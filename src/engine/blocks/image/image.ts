// The image and SVG blocks as HTML. A caller's image or drawing reaches the report only as an <img>
// with a `data:` address, never inline: an image runs no script, loads nothing and keeps its styles
// to itself. Before that, each is checked. A raster image must be the PNG or JPEG it declares, within
// the byte and pixel limits read from its header; its bytes are written out again, so the address
// holds nothing but canonical base64. A drawing is parsed as XML and refused if it holds scripts,
// HTML, links or styles that load something: the diagram block's check (diagram/svg.ts), the same
// rules for every SVG a report places as an image (#95 joins the SVG checks of the engine).
import { checkSvg, svgAddress, SvgRefusal } from "../../diagram/svg.ts";
import { escapeHtml, markup, type Html } from "../../html/html.ts";
import type { ImageBlock, SvgBlock } from "../../schema/types.ts";
import { utf8Bytes } from "../../text/limits.ts";
import type { BlockContext } from "../context.ts";
import { BLOCK_LIMITS, BlockError, base64Length, type BlockLimits } from "../limits.ts";
import { rasterSize } from "./raster.ts";

/** Base64 as JSON carries it: the standard alphabet, padded, with no line breaks. */
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

const tooLarge = (what: string, limit: number) =>
  new BlockError(
    "block-too-large",
    `The ${what} is larger than ${String(limit)} bytes.`,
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

export function renderImage(block: ImageBlock, context: BlockContext): Html {
  const limits = limitsOf(context);
  // the length is checked before the text is decoded, the bytes again after
  if (block.content.length > base64Length(limits.imageBytes))
    throw tooLarge("image", limits.imageBytes);
  if (block.content.length % 4 !== 0 || !BASE64.test(block.content)) {
    throw new BlockError("block-image", "The image is not base64.", "/content");
  }
  const bytes = Buffer.from(block.content, "base64");
  if (bytes.length > limits.imageBytes) throw tooLarge("image", limits.imageBytes);
  const size = rasterSize(bytes, block.mediaType, limits.imagePixels);
  // the pixels of all images together, from the header, before Chromium decodes any of them
  context.budget?.count("totalImagePixels", size.width * size.height);
  return placed(
    `data:${block.mediaType};base64,${bytes.toString("base64")}`,
    block.alt,
    block.width,
  );
}

/**
 * What drawing programs write that is no drawing: the XML declaration, comments (in XML, also those
 * inside a <style>, as the parser would drop them), a DOCTYPE that only names the SVG DTD, Inkscape's
 * editor settings and the metadata block; a CDATA section becomes the escaped text it holds, which
 * the parser reads as the same text. The check refuses each of them, so they go first; it
 * then checks whatever remains, so a cut that takes too little or too much lets nothing by. A
 * DOCTYPE with an internal subset, which could define entities, stays and is refused.
 */
const HEAD =
  /^\uFEFF?\s*(?:<\?xml\s[^>]*\?>)?\s*(?:<!DOCTYPE\s+svg(?:\s+PUBLIC\s+"[^"[\]]*"\s+"[^"[\]]*")?\s*>)?/;

/** `svg` without each part from `open` to `close`; each search goes on from the last, so linear. */
function cut(svg: string, open: string, close: (svg: string, from: number) => number): string {
  let kept = "";
  let from = 0;
  for (let at = svg.indexOf(open, from); at !== -1; at = svg.indexOf(open, from)) {
    const end = close(svg, at + open.length);
    if (end === -1) break; // left in place: the check refuses what is not well-formed
    kept += svg.slice(from, at);
    from = end;
  }
  return kept + svg.slice(from);
}

/** The end of an element that starts before `from`: its `/>`, or its closing tag. */
const elementEnd = (name: string) => (svg: string, from: number) => {
  const tag = svg.indexOf(">", from);
  if (tag === -1 || svg[tag - 1] === "/") return tag === -1 ? -1 : tag + 1;
  const closing = svg.indexOf(`</${name}>`, tag);
  return closing === -1 ? -1 : closing + name.length + 3;
};

/** CDATA sections as the text they hold, escaped, which the parser reads as the same text. */
function withoutCdata(svg: string): string {
  let kept = "";
  let from = 0;
  for (let at = svg.indexOf("<![CDATA[", from); at !== -1; at = svg.indexOf("<![CDATA[", from)) {
    const end = svg.indexOf("]]>", at + 9);
    if (end === -1) break; // left in place, and refused
    kept += svg.slice(from, at) + escapeHtml(svg.slice(at + 9, end));
    from = end + 3;
  }
  return kept + svg.slice(from);
}

function withoutEditorParts(svg: string): string {
  const comments = cut(withoutCdata(svg), "<!--", (text, from) => {
    const end = text.indexOf("-->", from);
    return end === -1 ? -1 : end + 3;
  });
  const parts = ["sodipodi:namedview", "metadata"].reduce(
    (text, name) => cut(text, `<${name}`, elementEnd(name)),
    comments,
  );
  return parts.replace(HEAD, "");
}

export function renderSvg(block: SvgBlock, context: BlockContext): Html {
  const limits = limitsOf(context);
  if (utf8Bytes(block.content) > limits.svgBytes) throw tooLarge("drawing", limits.svgBytes);
  let xml: string;
  try {
    xml = checkSvg(withoutEditorParts(block.content)).xml;
  } catch (error) {
    if (!(error instanceof Error && error.cause instanceof SvgRefusal)) throw error;
    // the reason is one of the check's own words, never a part of the drawing
    const message = `The drawing is refused: ${error.cause.reason}.`;
    throw new BlockError("block-image", message, "/content");
  }
  return placed(svgAddress(xml), block.alt, block.width);
}
