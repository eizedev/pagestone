// What a font says of its characters: which it has a glyph for (the table cmap), and how wide each
// prints (hmtx). Kerning is left out: it moves a label by a fraction of a character, and the layout
// leaves more room than that.
import { FontFileError, tableOf, type FontTables } from "./tables.ts";

/** The last code point of Unicode: a file that names one past it is no font. */
const LAST_CODE = 0x10ffff;

/**
 * The most characters a list of all of Unicode may name, each of which stays in memory: Unicode has
 * about 160,000, and the largest fonts hold less than half of them.
 */
const MOST_CHARACTERS = 200_000;

const DAMAGED_LIST = "The font's list of characters is damaged.";

/**
 * Counts the characters of a list against `most`: no character stands in two parts of a list, so one
 * with more is damaged, and reading it could take minutes.
 */
function counter(most: number): (first: number, last: number) => void {
  let left = most;
  return (first, last) => {
    left -= Math.max(0, last - first + 1);
    if (left < 0) throw new FontFileError(DAMAGED_LIST);
  };
}

/** Characters to glyphs from a cmap subtable in format 12 (all of Unicode). */
function cmapFormat12(cmap: Buffer, at: number): Map<number, number> {
  const glyphs = new Map<number, number>();
  const count = counter(MOST_CHARACTERS);
  for (let i = 0; i < cmap.readUInt32BE(at + 12); i++) {
    const group = at + 16 + i * 12;
    const first = cmap.readUInt32BE(group);
    const last = cmap.readUInt32BE(group + 4);
    const glyph = cmap.readUInt32BE(group + 8);
    if (last > LAST_CODE) throw new FontFileError(DAMAGED_LIST);
    count(first, last);
    for (let code = first; code <= last; code++) glyphs.set(code, glyph + code - first);
  }
  return glyphs;
}

/** Characters to glyphs from a cmap subtable in format 4 (the Basic Multilingual Plane). */
function cmapFormat4(cmap: Buffer, at: number): Map<number, number> {
  const glyphs = new Map<number, number>();
  const segments = cmap.readUInt16BE(at + 6) / 2;
  const ends = at + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const offsets = deltas + segments * 2;
  const count = counter(0x10000);
  for (let s = 0; s < segments; s++) {
    const read = (base: number) => cmap.readUInt16BE(base + s * 2);
    const [end, start, delta, offset] = [read(ends), read(starts), read(deltas), read(offsets)];
    count(start, end);
    for (let code = start; code <= end && code !== 0xffff; code++) {
      const place = offsets + s * 2 + offset + (code - start) * 2;
      const glyph = offset === 0 ? code + delta : cmap.readUInt16BE(place);
      if (glyph !== 0) glyphs.set(code, (glyph + (offset === 0 ? 0 : delta)) & 0xffff);
    }
  }
  return glyphs;
}

/**
 * Each character's glyph, from the font's Unicode subtable: the one of all Unicode first.
 * @internal exported for scripts/font-metrics.ts, which lists the symbol font's characters
 */
export function characterGlyphs(font: Pick<FontTables, "tables">): Map<number, number> {
  const cmap = tableOf(font, "cmap");
  const subtables = new Map<string, number>();
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const record = 4 + i * 8;
    const key = `${String(cmap.readUInt16BE(record))}/${String(cmap.readUInt16BE(record + 2))}`;
    subtables.set(key, cmap.readUInt32BE(record + 4));
  }
  // platform 3 is Windows, 0 Unicode: a font made on a Mac may have the second alone
  for (const key of ["3/10", "0/6", "0/4", "3/1", "0/3", "0/2", "0/1", "0/0"]) {
    const at = subtables.get(key);
    const format = at === undefined ? undefined : cmap.readUInt16BE(at);
    if (at !== undefined && format === 12) return cmapFormat12(cmap, at);
    if (at !== undefined && format === 4) return cmapFormat4(cmap, at);
  }
  throw new FontFileError(
    "The font has no list of Unicode characters in a format that can be read.",
  );
}

/** Each character's advance width in font units, and the font's units per em. */
export function advances(font: FontTables): {
  readonly unitsPerEm: number;
  readonly widths: ReadonlyMap<number, number>;
} {
  const unitsPerEm = tableOf(font, "head").readUInt16BE(18);
  const metrics = tableOf(font, "hhea").readUInt16BE(34);
  const hmtx = tableOf(font, "hmtx");
  const glyphs = tableOf(font, "maxp").readUInt16BE(4);
  if (unitsPerEm === 0 || metrics === 0) throw new FontFileError("The font's widths are damaged.");
  const widthOf = (glyph: number) => {
    // the glyphs after the last width share it
    const index = Math.min(glyph, metrics - 1);
    return hmtx.readUInt16BE(font.shortMetrics ? 1 + 2 * index : 4 * index);
  };
  const widths = new Map<number, number>();
  for (const [code, glyph] of characterGlyphs(font)) {
    // glyph 0 is the sign for a missing character, and a font may name one it does not have
    if (glyph !== 0 && glyph < glyphs) widths.set(code, widthOf(glyph));
  }
  return { unitsPerEm, widths };
}
