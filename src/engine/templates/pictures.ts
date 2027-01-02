// The pictures of a template: its logo, and those its CSS and its layout place by name. Each passes the
// checks of an image or an svg block when the folder is read. A render puts them into the document as
// `data:` addresses after the worker has ended, so they are neither parsed nor held there.
import { randomBytes } from "node:crypto";
import { isUtf8 } from "node:buffer";
import { rasterSize, rasterTypeOf } from "../blocks/image/raster.ts";
import { BlockError, type BlockLimits } from "../blocks/limits.ts";
import type { Logo } from "../schema/types.ts";
import { checkDrawing, svgAddress } from "../svg/check.ts";
import { SvgRefusal } from "../svg/refusal.ts";

/** A checked picture or drawing, its file as base64. */
export type TemplatePicture = Pick<Logo, "mediaType" | "content">;

/** The limits of a picture's file: those of an image block for a PNG or JPEG, of an svg block for an SVG. */
export type PictureLimits = Pick<BlockLimits, "imageBytes" | "imagePixels" | "svgBytes">;

/** A file that is no picture a document can hold; the message is the reason, as a sentence. */
export class PictureError extends Error {
  override readonly name = "PictureError";
}

/** Whether a file is meant as SVG: UTF-8 text that starts with a tag, after a byte order mark and spaces. */
const startsSvg = (bytes: Buffer): boolean =>
  /^\uFEFF?\s*</.test(bytes.toString("utf8", 0, 1024)) && isUtf8(bytes);

/** The picture in `content`, whose kind its bytes say. Throws a PictureError for any other file. */
export function pictureFrom(content: Uint8Array, limits: PictureLimits): TemplatePicture {
  const bytes = Buffer.from(content.buffer, content.byteOffset, content.byteLength);
  const mediaType = rasterTypeOf(bytes) ?? (startsSvg(bytes) ? "image/svg+xml" : undefined);
  const drawing = mediaType === "image/svg+xml";
  const most = drawing ? limits.svgBytes : limits.imageBytes;
  if (bytes.length > most) {
    const kind = drawing ? "a drawing" : "an image";
    throw new PictureError(`It has more than ${String(most)} bytes, the limit of ${kind}.`);
  }
  if (mediaType === undefined) throw new PictureError("It is no PNG, JPEG or SVG file.");
  try {
    if (drawing) checkDrawing(new TextDecoder().decode(bytes), "logo");
    else rasterSize(bytes, mediaType, limits.imagePixels);
  } catch (error) {
    if (!(error instanceof BlockError || error instanceof SvgRefusal)) throw error;
    const why = error instanceof SvgRefusal ? `${error.reason}.` : error.message;
    throw new PictureError(`It is refused: ${why}`);
  }
  return Object.freeze({ mediaType, content: bytes.toString("base64") });
}

/**
 * The `data:` address of a checked picture. A drawing gets the document's body font here, so this runs
 * while the document prints in its fonts (fonts/in-use.ts).
 */
function pictureAddress({ mediaType, content }: TemplatePicture): string {
  if (mediaType !== "image/svg+xml") return `data:${mediaType};base64,${content}`;
  const source = new TextDecoder().decode(Buffer.from(content, "base64"));
  return svgAddress(checkDrawing(source, "logo").xml);
}

/** The pictures of a render, each with the mark that stands for it in the worker's output. */
export interface PictureMarks {
  readonly marks: Readonly<Record<string, string>>;
  /** `html` with the address of each marked picture, or undefined when it has more than `most` bytes. */
  readonly place: (html: string, most: number) => string | undefined;
}

/** The marks of `pictures`: random, so nothing a report holds can be one. */
export function markPictures(pictures: Readonly<Record<string, TemplatePicture>>): PictureMarks {
  const names = Object.keys(pictures);
  const prefix = `ps-picture-${randomBytes(16).toString("hex")}-`;
  const marks = Object.fromEntries(
    names.map((name, index) => [name, `${prefix}${String(index)}-`]),
  );
  const place = (html: string, most: number) => {
    const [first = "", ...rest] = html.split(prefix);
    const addresses = new Map<string, string>();
    const parts = [first];
    let bytes = Buffer.byteLength(html, "utf8");
    for (const part of rest) {
      const end = part.indexOf("-");
      const index = part.slice(0, end);
      const picture = pictures[names[Number(index)] ?? ""];
      const address =
        addresses.get(index) ?? (picture === undefined ? "" : pictureAddress(picture));
      addresses.set(index, address);
      bytes += address.length;
      if (bytes > most) return undefined;
      parts.push(address, part.slice(end + 1));
    }
    return parts.join("");
  };
  return { marks, place };
}
