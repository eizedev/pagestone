// The image and SVG blocks: a caller's picture or drawing, placed as an image (blocks/image/).
import { BLOCK_LIMITS } from "../../blocks/limits.ts";
import { blockType, object, text } from "../build.ts";
import { LIMITS } from "../limits.ts";

const MIB = 1024 * 1024;

// alternative text is a sentence or two, as long as a title may be
const alt = text(
  "What it shows, for readers who cannot see it, in the report's language. Empty for a picture that only decorates.",
  LIMITS.title,
);

const width = {
  type: "integer",
  description:
    "Its width in percent of the width it has room for, 1 to 100. Without it: its own size, at most the full width.",
  minimum: 1,
  maximum: 100,
} as const;

// what a picture is made of, in an image block and, in one format more, as a cover's logo
const picture = {
  mediaType: {
    description: "The file's format: `image/png` or `image/jpeg`. Its first bytes must match.",
    enum: ["image/png", "image/jpeg"],
  },
  content: {
    type: "string",
    description: `The file as base64. Once decoded, at most the render's image limit (limits.block.imageBytes, ${String(BLOCK_LIMITS.imageBytes / MIB)} MiB by default) and pixel limit (limits.block.imagePixels, ${String(BLOCK_LIMITS.imagePixels / 1_000_000)} million by default), which the renderer checks.`,
    pattern: "^[A-Za-z0-9+/]*={0,2}$",
  },
  alt,
} as const;

export const image = object(
  "A picture in PNG or JPEG, sent as base64 and placed as it is.",
  { type: blockType("image"), ...picture, width },
  ["type", "mediaType", "content", "alt"],
);

export const logo = object(
  "A logo on the cover: a picture in PNG, JPEG or SVG, sent as base64, checked as an image block is, an SVG as an svg block is. It takes the place of the template's logo.",
  {
    mediaType: {
      description:
        "The file's format: `image/png`, `image/jpeg` or `image/svg+xml`. The file must be of it.",
      enum: ["image/png", "image/jpeg", "image/svg+xml"],
    },
    content: {
      ...picture.content,
      description: `The file as base64, an SVG too. Once decoded, a PNG or JPEG keeps the limits of an image block, and an SVG the one of an svg block (limits.block.svgBytes, ${String(BLOCK_LIMITS.svgBytes / MIB)} MiB by default), which the renderer checks.`,
    },
    alt,
  },
  ["mediaType", "content", "alt"],
);

export const svg = object(
  "A drawing in SVG, checked and placed as an image: no scripts, HTML, links or loaded styles.",
  {
    type: blockType("svg"),
    content: {
      type: "string",
      description: `The SVG text, with a viewBox: at most the render's drawing limit as UTF-8 (limits.block.svgBytes, ${String(BLOCK_LIMITS.svgBytes / MIB)} MiB by default), which the renderer checks.`,
    },
    alt,
    width,
  },
  ["type", "content", "alt"],
);
