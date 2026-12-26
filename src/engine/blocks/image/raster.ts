// The size of a caller's raster image, read from its file's header before anything decodes it, and
// the check that the file is what the block declares. Only PNG and JPEG are taken: the formats of
// logos, charts and photos for print. A file whose first bytes do not match its declared type, or
// whose header holds no size, is refused.
import { BlockError, overBlock } from "../limits.ts";

/** The media types an image block may declare. */
export type RasterType = "image/png" | "image/jpeg";

/** The pixel size of an image. */
export interface PixelSize {
  readonly width: number;
  readonly height: number;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * JPEG markers of a start of frame, which holds the size: every SOFn but DHT (C4), JPG (C8) and
 * DAC (CC), which share the range.
 */
const START_OF_FRAME = new Set([
  ...[0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7],
  ...[0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf],
]);

/**
 * JPEG markers of the segments that may stand before the frame, each followed by its length: the
 * tables (DHT, DAC, DQT, DNL, DRI), the application segments (APP0 to APP15), such as EXIF and
 * colour profiles, and a comment (COM). ITU-T T.81, table B.1.
 */
const BEFORE_FRAME = new Set([
  ...[0xc4, 0xcc, 0xdb, 0xdc, 0xdd, 0xfe],
  ...Array.from({ length: 16 }, (_, i) => 0xe0 + i),
]);

/** JPEG markers that stand alone, without a length: TEM and the restarts RST0 to RST7. */
const ALONE = new Set([0x01, ...Array.from({ length: 8 }, (_, i) => 0xd0 + i)]);

const refuse = (reason: string) =>
  new BlockError("block-image", `The image ${reason}.`, "/content");

/** PNG: the signature, then the IHDR chunk with the width and height. */
function pngSize(bytes: Buffer): PixelSize | undefined {
  if (bytes.length < 24 || !PNG_SIGNATURE.every((byte, i) => bytes[i] === byte)) return undefined;
  if (bytes.toString("latin1", 12, 16) !== "IHDR") throw refuse("has no PNG header");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** A JPEG's start of image, and the marker of its first segment. */
const startsJpeg = (bytes: Buffer) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

/**
 * JPEG: the start of image, then segments up to the first start of frame, whose size is the
 * picture's: Chromium's decoder, libjpeg-turbo, fails at a second one. The walk must take the same
 * steps as that decoder, or a file could show each of them another frame. So it takes only what
 * T.81 allows here, and refuses anything else: bytes between two segments, which the decoder skips
 * until it finds the next marker, and markers it knows no length for.
 */
function jpegSize(bytes: Buffer): PixelSize | undefined {
  if (bytes.length < 4 || !startsJpeg(bytes)) return undefined;
  // every step moves forward, so the walk ends within the file
  for (let at = 2; at + 4 <= bytes.length;) {
    if (bytes[at] !== 0xff) break;
    const marker = bytes[at + 1] ?? 0;
    if (marker === 0xff) {
      at += 1; // a fill byte: any number of them may stand before a marker
    } else if (ALONE.has(marker)) {
      at += 2;
    } else if (START_OF_FRAME.has(marker) && at + 9 <= bytes.length) {
      return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
    } else {
      const length = bytes.readUInt16BE(at + 2);
      // the length counts its own two bytes
      if (!BEFORE_FRAME.has(marker) || length < 2) break;
      at += 2 + length;
    }
  }
  throw refuse("has no JPEG frame with its size");
}

/** The type of a file from its first bytes, a PNG's signature or a JPEG's start of image, or none. */
export function rasterTypeOf(bytes: Buffer): RasterType | undefined {
  if (bytes.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((byte, i) => bytes[i] === byte)) {
    return "image/png";
  }
  return startsJpeg(bytes) ? "image/jpeg" : undefined;
}

const READERS: Readonly<Record<RasterType, (bytes: Buffer) => PixelSize | undefined>> = {
  "image/png": pngSize,
  "image/jpeg": jpegSize,
};

/**
 * The pixel size of `bytes`, which must be a file of `type` with a size within `pixels`. Throws a
 * BlockError at `/content` otherwise.
 */
export function rasterSize(bytes: Buffer, type: RasterType, pixels: number): PixelSize {
  // an own property only: the type of an unchecked block could be `constructor`
  const size = Object.hasOwn(READERS, type) ? READERS[type](bytes) : undefined;
  if (size === undefined) throw refuse("is not of the media type the block gives");
  if (size.width === 0 || size.height === 0) throw refuse("has no size");
  if (size.width * size.height > pixels) {
    const message = `The image has more than ${String(pixels)} pixels.`;
    const ways = ["Send an image with fewer pixels"];
    throw overBlock(message, "imagePixels", pixels, ways, "/content");
  }
  return size;
}
