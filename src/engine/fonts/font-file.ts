// What Pagestone reads of an operator's font file: the family, weight and style it says it has, and
// how wide its characters print. Its outlines are left to Chromium, which checks them itself and
// embeds in the PDF only the characters a document prints.
import { FONT_NAME_PATTERN } from "../tokens/values.ts";
import { advances } from "./characters.ts";
import { FontFileError, fontTables, readingFont, slice, tableOf } from "./tables.ts";
import type { FontFormat, FontTables } from "./tables.ts";

/** A font of the operator's: one family in one weight and style, from one file. */
export interface OperatorFont {
  /** The family name as the file has it: what a design names. */
  readonly family: string;
  readonly weight: number;
  readonly italic: boolean;
  readonly format: FontFormat;
  readonly content: Buffer;
  /** The width of each character the font has, in ems. */
  readonly widths: ReadonlyMap<number, number>;
}

/** The tables a browser refuses a font without, beside its outlines. */
const NEEDED = ["cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post"];

/** The numbers of the names read: the family, and the one of a family with more than four faces. */
const FAMILY = 1;
const TYPOGRAPHIC_FAMILY = 16;

/**
 * The family names of a font by their number, English first, as `name` holds them. Every record may
 * point to the same 64 KB, so only one that is better than what was read is decoded: three at most
 * for each number.
 */
function familyNames(font: FontTables): ReadonlyMap<number, string> {
  const table = tableOf(font, "name");
  const texts = table.readUInt16BE(4);
  const found = new Map<number, { rank: number; text: string }>();
  for (let i = 0; i < table.readUInt16BE(2); i++) {
    const record = 6 + i * 12;
    const [platform, , language, id, length, offset] = [0, 2, 4, 6, 8, 10].map((at) =>
      table.readUInt16BE(record + at),
    ) as [number, number, number, number, number, number];
    if (id !== FAMILY && id !== TYPOGRAPHIC_FAMILY) continue;
    // 0x409 is English of the United States on Windows, which every font with names has
    const rank = platform === 3 && language === 0x409 ? 0 : platform === 1 ? 2 : 1;
    if (rank >= (found.get(id)?.rank ?? Infinity)) continue;
    const bytes = slice(table, texts + offset, length);
    // platform 1 is the old Macintosh, one byte a letter; the others are UTF-16
    const text =
      platform === 1 ? bytes.toString("latin1") : new TextDecoder("utf-16be").decode(bytes);
    if (text !== "") found.set(id, { rank, text });
  }
  return new Map([...found].map(([id, { text }]) => [id, text]));
}

const FONT_NAME = new RegExp(FONT_NAME_PATTERN, "u");

/** The family: name 16 where a family has more than four faces, else name 1. */
function familyOf(font: FontTables): string {
  const names = familyNames(font);
  const family = names.get(TYPOGRAPHIC_FAMILY) ?? names.get(FAMILY);
  if (family === undefined) throw new FontFileError("The font does not say its family.");
  if (!FONT_NAME.test(family)) {
    throw new FontFileError(
      "The font's family has a name a design cannot use: only letters, digits, spaces, `_`, `.` and `-`.",
    );
  }
  return family;
}

function fontIn(content: Buffer): OperatorFont {
  const font = fontTables(content);
  if (font.tables.has("fvar")) {
    throw new FontFileError(
      "It is a variable font, which holds every weight in one file. Use one file for each weight: most families offer them as static fonts.",
    );
  }
  for (const tag of NEEDED) tableOf(font, tag);
  if (!font.tables.has("CFF ") && !(font.tables.has("glyf") && font.tables.has("loca"))) {
    throw new FontFileError("The font has no outlines a PDF can embed.");
  }
  const family = familyOf(font);
  const { unitsPerEm, widths } = advances(font);
  const style = tableOf(font, "OS/2");
  return Object.freeze({
    family,
    weight: Math.min(1000, Math.max(1, style.readUInt16BE(4))),
    // bit 0 is italic, bit 9 oblique
    italic: (style.readUInt16BE(62) & 0b10_0000_0001) !== 0,
    format: font.format,
    content,
    widths: new Map([...widths].map(([code, width]) => [code, width / unitsPerEm] as const)),
  });
}

/** The font in the file's `content`. Throws a FontFileError for one Pagestone cannot print with. */
export const readFont = (content: Uint8Array): OperatorFont =>
  readingFont(() => fontIn(Buffer.from(content)));
