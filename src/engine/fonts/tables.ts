// The tables of a font file, by tag, whatever wraps them: TTF and OTF hold them as they are, WOFF
// packs each with zlib, and WOFF2 all of them together with Brotli. node:zlib unpacks both, so no
// package is needed. A file is untrusted: every offset is checked, and what it unpacks to is capped.
import { brotliDecompressSync, inflateSync } from "node:zlib";

/** Why a file is no font Pagestone can print with, as a sentence for the operator. */
export class FontFileError extends Error {
  override readonly name = "FontFileError";
}

/** How a font file is packed, as a `data:` address and `format()` of CSS name it. */
export type FontFormat = "ttf" | "otf" | "woff" | "woff2";

export interface FontTables {
  readonly format: FontFormat;
  readonly tables: ReadonlyMap<string, Buffer>;
  /** Whether WOFF2 holds `hmtx` in its shorter form: a byte of flags, then the widths alone. */
  readonly shortMetrics: boolean;
}

/** The most bytes the tables of one file unpack to: a large Chinese font has about 20 MB. */
const UNPACKED_BYTES = 64 * 1024 * 1024;

/** A file whose parts do not lie where it says, such as one that was cut off. */
const DAMAGED = "The font file is damaged or incomplete.";

/** `length` bytes of `file` from `offset`, or the problem that they are not all there. */
export function slice(file: Buffer, offset: number, length: number): Buffer {
  if (offset + length > file.length) throw new FontFileError(DAMAGED);
  return file.subarray(offset, offset + length);
}

const tagAt = (file: Buffer, offset: number) => slice(file, offset, 4).toString("latin1");

function sfntTables(file: Buffer): Map<string, Buffer> {
  const tables = new Map<string, Buffer>();
  for (let i = 0; i < file.readUInt16BE(4); i++) {
    const entry = 12 + i * 16;
    const [offset, length] = [file.readUInt32BE(entry + 8), file.readUInt32BE(entry + 12)];
    tables.set(tagAt(file, entry), slice(file, offset, length));
  }
  return tables;
}

function woffTables(file: Buffer): Map<string, Buffer> {
  const tables = new Map<string, Buffer>();
  let left = UNPACKED_BYTES;
  for (let i = 0; i < file.readUInt16BE(12); i++) {
    const entry = 44 + i * 20;
    const stored = slice(file, file.readUInt32BE(entry + 4), file.readUInt32BE(entry + 8));
    const length = file.readUInt32BE(entry + 12);
    left -= length;
    if (left < 0) throw new FontFileError("The font is too large once it is unpacked.");
    // a length of 0 is no cap for zlib
    const table =
      stored.length < length ? inflateSync(stored, { maxOutputLength: length }) : stored;
    tables.set(tagAt(file, entry), table);
  }
  return tables;
}

/** The tags WOFF2 writes as their place in this list, which its specification fixes. */
const WOFF2_TAGS = (
  "cmap head hhea hmtx maxp name OS/2 post cvt_ fpgm glyf loca prep CFF_ VORG EBDT EBLC gasp " +
  "hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL " +
  "SVG_ sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx " +
  "opbd prop trak Zapf Silf Glat Gloc Feat Sill"
)
  .split(" ")
  .map((tag) => tag.replace("_", " "));

/** Reads the numbers of WOFF2's list of tables, seven bits a byte, from `at` on. */
class Base128 {
  readonly #file: Buffer;
  at: number;

  constructor(file: Buffer, at: number) {
    this.#file = file;
    this.at = at;
  }

  next(): number {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      const byte = this.#file.readUInt8(this.at++);
      value = value * 128 + (byte & 0x7f);
      if (byte < 0x80) return value;
    }
    throw new FontFileError(DAMAGED);
  }
}

function woff2Tables(file: Buffer): Pick<FontTables, "tables" | "shortMetrics"> {
  const list = new Base128(file, 48);
  const entries: { tag: string; length: number; transformed: boolean }[] = [];
  for (let i = 0; i < file.readUInt16BE(12); i++) {
    const flags = file.readUInt8(list.at++);
    let tag = WOFF2_TAGS[flags & 0x3f];
    if (tag === undefined) {
      tag = tagAt(file, list.at);
      list.at += 4;
    }
    const version = flags >> 6;
    // the outlines are transformed in version 0 and as they are in 3; every other table in any but 0
    const transformed = tag === "glyf" || tag === "loca" ? version !== 3 : version !== 0;
    const length = list.next();
    entries.push({ tag, length: transformed ? list.next() : length, transformed });
  }
  const packed = slice(file, list.at, file.readUInt32BE(20));
  const all = brotliDecompressSync(packed, { maxOutputLength: UNPACKED_BYTES });
  const tables = new Map<string, Buffer>();
  let at = 0;
  for (const { tag, length } of entries) {
    tables.set(tag, slice(all, at, length));
    at += length;
  }
  return {
    tables,
    shortMetrics: entries.some(({ tag, transformed }) => tag === "hmtx" && transformed),
  };
}

/** The tables by the first four bytes of a file, which say how it is packed. */
function unpacked(file: Buffer): FontTables {
  switch (file.toString("latin1", 0, 4)) {
    case "\0\x01\0\0":
    case "true":
      return { format: "ttf", tables: sfntTables(file), shortMetrics: false };
    case "OTTO":
      return { format: "otf", tables: sfntTables(file), shortMetrics: false };
    case "wOFF":
      return { format: "woff", tables: woffTables(file), shortMetrics: false };
    case "wOF2":
      return { format: "woff2", ...woff2Tables(file) };
    case "ttcf":
      throw new FontFileError("It is a collection of fonts. Use one file for each weight.");
    default:
      throw new FontFileError("It is no TTF, OTF, WOFF or WOFF2 font.");
  }
}

/**
 * What `read` makes of a font, or a FontFileError: a place outside a table is a RangeError of
 * Buffer, and what cannot be unpacked is an error of zlib.
 */
export function readingFont<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof FontFileError) throw error;
    const unpacking = typeof (error as NodeJS.ErrnoException).code === "string";
    if (error instanceof RangeError || unpacking) {
      throw new FontFileError(DAMAGED, { cause: error });
    }
    throw error;
  }
}

/** The tables of the font in `bytes`. Throws a FontFileError for a file that is none. */
export const fontTables = (bytes: Uint8Array): FontTables =>
  readingFont(() => unpacked(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)));

/** The table `tag`, or the problem that the font has none. */
export function tableOf({ tables }: Pick<FontTables, "tables">, tag: string): Buffer {
  const found = tables.get(tag);
  if (found === undefined) {
    throw new FontFileError(`The font lacks the table ${tag.trim()}, which a browser needs.`);
  }
  return found;
}
