// Writes the advance widths of the body font, Inter, that charts measure their text with on the
// server (src/engine/fonts/metrics.ts), and the characters the symbol font, DejaVu Sans, has, so a
// render can warn about a character no bundled font has (src/engine/fonts/embed.ts). Run it with
// `npm run fonts` after a change to the faces or to a @fontsource version.
// test/engine/fonts.test.ts fails while a file is stale.
//
// It reads the WOFF 1.0 files that src/engine/fonts/faces.ts lists: the same files the templates
// embed (src/engine/fonts/embed.ts). A WOFF file is an OpenType font with each table
// compressed by zlib, so node:zlib and the four tables below are enough: head (units per em),
// hhea (how many glyphs have their own width), hmtx (the widths) and cmap (which glyph a character uses). Kerning is left out: it moves a label by
// a fraction of a character, and the layout leaves more room than that.
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { format, resolveConfig } from "prettier";
import {
  FACES,
  faceFile,
  SUBSETS,
  SYMBOL_FACES,
  type FontFace,
} from "../src/engine/fonts/faces.ts";

const root = new URL("../", import.meta.url);

/** The generated files, from the repository root. */
export const GENERATED = "src/engine/fonts/generated/inter.ts";
export const GENERATED_SYMBOLS = "src/engine/fonts/generated/dejavu.ts";

/** The decompressed tables of a WOFF 1.0 file, by tag. */
function woffTables(file: Buffer): Map<string, Buffer> {
  if (file.toString("latin1", 0, 4) !== "wOFF") throw new Error("not a WOFF 1.0 file");
  const tables = new Map<string, Buffer>();
  for (let i = 0; i < file.readUInt16BE(12); i++) {
    const entry = 44 + i * 20;
    const offset = file.readUInt32BE(entry + 4);
    const stored = file.subarray(offset, offset + file.readUInt32BE(entry + 8));
    const length = file.readUInt32BE(entry + 12);
    tables.set(
      file.toString("latin1", entry, entry + 4),
      stored.length < length ? inflateSync(stored) : stored,
    );
  }
  return tables;
}

function table(tables: Map<string, Buffer>, tag: string): Buffer {
  const found = tables.get(tag);
  if (!found) throw new Error(`the font has no ${tag} table`);
  return found;
}

/** Characters to glyphs from a cmap subtable in format 12 (all of Unicode). */
function cmapFormat12(cmap: Buffer, at: number): Map<number, number> {
  const glyphs = new Map<number, number>();
  for (let i = 0; i < cmap.readUInt32BE(at + 12); i++) {
    const group = at + 16 + i * 12;
    const [first, last, glyph] = [0, 4, 8].map((o) => cmap.readUInt32BE(group + o)) as [
      number,
      number,
      number,
    ];
    for (let code = first; code <= last; code++) glyphs.set(code, glyph + code - first);
  }
  return glyphs;
}

/** Characters to glyphs from a cmap subtable in format 4 (the Basic Multilingual Plane). */
function cmapFormat4(cmap: Buffer, at: number): Map<number, number> {
  const glyphs = new Map<number, number>();
  const segments = cmap.readUInt16BE(at + 6) / 2;
  const ends = at + 14;
  const [starts, deltas, offsets] = [1, 2, 3].map((n) => ends + n * segments * 2 + 2);
  for (let s = 0; s < segments; s++) {
    const read = (base: number | undefined) => cmap.readUInt16BE((base ?? 0) + s * 2);
    const [end, start, delta, offset] = [read(ends), read(starts), read(deltas), read(offsets)];
    for (let code = start; code <= end && code !== 0xffff; code++) {
      const place = (offsets ?? 0) + s * 2 + offset + (code - start) * 2;
      const glyph = offset === 0 ? code + delta : cmap.readUInt16BE(place);
      if (glyph !== 0) glyphs.set(code, (glyph + (offset === 0 ? 0 : delta)) & 0xffff);
    }
  }
  return glyphs;
}

/** The Unicode subtable of a cmap table: Windows full Unicode first, then the BMP. */
function characterGlyphs(cmap: Buffer): Map<number, number> {
  const subtables = new Map<string, number>();
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const record = 4 + i * 8;
    const key = `${String(cmap.readUInt16BE(record))}/${String(cmap.readUInt16BE(record + 2))}`;
    subtables.set(key, cmap.readUInt32BE(record + 4));
  }
  const full = subtables.get("3/10");
  if (full !== undefined && cmap.readUInt16BE(full) === 12) return cmapFormat12(cmap, full);
  const bmp = subtables.get("3/1");
  if (bmp !== undefined && cmap.readUInt16BE(bmp) === 4) return cmapFormat4(cmap, bmp);
  throw new Error("the font has no Windows Unicode cmap in format 4 or 12");
}

/** Each character's advance width in font units, and the font's units per em. */
function advances(file: Buffer): { unitsPerEm: number; widths: Map<number, number> } {
  const tables = woffTables(file);
  const hmtx = table(tables, "hmtx");
  const metrics = table(tables, "hhea").readUInt16BE(34);
  const widths = new Map<number, number>();
  for (const [code, glyph] of characterGlyphs(table(tables, "cmap"))) {
    widths.set(code, hmtx.readUInt16BE(4 * Math.min(glyph, metrics - 1)));
  }
  return { unitsPerEm: table(tables, "head").readUInt16BE(18), widths };
}

/**
 * The widths as text: runs of consecutive characters, `first:width,width,...`, joined by `;`, in
 * decimal, so the file stays a few lines long and holds nothing that reads as a length or colour.
 */
function encode(widths: Map<number, number>): string {
  const runs: string[] = [];
  let run: number[] = [];
  let first = -1;
  const codes = [...widths.keys()].sort((a, b) => a - b);
  for (const code of codes) {
    if (code !== first + run.length) {
      if (run.length > 0) runs.push(`${String(first)}:${run.join(",")}`);
      [first, run] = [code, []];
    }
    run.push(widths.get(code) ?? 0);
  }
  if (run.length > 0) runs.push(`${String(first)}:${run.join(",")}`);
  return runs.join(";");
}

/** The widths of one face, from all its subsets; a character in two subsets has one width. */
async function face(source: FontFace): Promise<{ unitsPerEm: number; text: string }> {
  const require = createRequire(import.meta.url);
  const merged = new Map<number, number>();
  let unitsPerEm = 0;
  for (const subset of SUBSETS) {
    const name = faceFile(source, subset);
    const font = advances(await readFile(require.resolve(name)));
    if (unitsPerEm !== 0 && font.unitsPerEm !== unitsPerEm)
      throw new Error(`${name}: other units per em`);
    unitsPerEm = font.unitsPerEm;
    for (const [code, width] of font.widths) {
      if ((merged.get(code) ?? width) !== width)
        throw new Error(`${name}: U+${code.toString(16)} differs`);
      merged.set(code, width);
    }
  }
  return { unitsPerEm, text: encode(merged) };
}

/** The version of a Fontsource package, for the header of a generated file. */
async function versionOf(source: FontFace): Promise<string> {
  const require = createRequire(import.meta.url);
  const { version } = JSON.parse(
    await readFile(require.resolve(`${source.package}/package.json`), "utf8"),
  ) as { version: string };
  return version;
}

/** TypeScript source, formatted as Prettier formats the repository. */
async function formatted(lines: readonly string[], file: string): Promise<string> {
  const config = await resolveConfig(new URL(file, root));
  return format(lines.join("\n"), { ...config, parser: "typescript" });
}

/** The content of the generated file of Inter's widths. */
export async function generate(): Promise<string> {
  const version = await versionOf(FACES.regular);
  const [regular, bold] = await Promise.all([face(FACES.regular), face(FACES.bold)]);
  if (regular.unitsPerEm !== bold.unitsPerEm) throw new Error("the faces differ in units per em");
  const lines = [
    `// Generated by \`npm run fonts\` from ${FACES.regular.package} ${version} (SIL Open Font License 1.1). Do not edit.`,
    "// The advance widths of Inter in font units, by character: runs of `first:width,...` joined by `;`.",
    // typed as plain strings, so the declaration file does not repeat the widths
    `export const inter: { readonly unitsPerEm: number; readonly regular: string; readonly bold: string } = ${JSON.stringify({ unitsPerEm: regular.unitsPerEm, regular: regular.text, bold: bold.text })};`,
  ];
  return formatted(lines, GENERATED);
}

/** Characters as runs of consecutive ones, `first-last` or `first` alone, joined by `,`. */
function encodeRuns(characters: ReadonlySet<number>): string {
  const runs: string[] = [];
  const codes = [...characters].sort((a, b) => a - b);
  for (let i = 0; i < codes.length;) {
    const first = codes[i] ?? 0;
    let last = first;
    while (codes[i + 1] === last + 1) [i, last] = [i + 1, last + 1];
    runs.push(first === last ? String(first) : `${String(first)}-${String(last)}`);
    i++;
  }
  return runs.join(",");
}

/**
 * The content of the generated file of the symbol font's characters: those either face has, so a
 * warning about a missing glyph errs towards silence for the few characters only one face has.
 */
export async function generateSymbols(): Promise<string> {
  const require = createRequire(import.meta.url);
  const characters = new Set<number>();
  for (const source of SYMBOL_FACES) {
    const file = await readFile(require.resolve(faceFile(source, "latin")));
    for (const code of characterGlyphs(table(woffTables(file), "cmap")).keys())
      characters.add(code);
  }
  const [source] = SYMBOL_FACES;
  const lines = [
    `// Generated by \`npm run fonts\` from ${source.package} ${await versionOf(source)} (DejaVu Fonts License). Do not edit.`,
    "// The characters DejaVu Sans has a glyph for, in either face: runs of `first-last` joined by `,`.",
    `export const dejavu: string = ${JSON.stringify(encodeRuns(characters))};`,
  ];
  return formatted(lines, GENERATED_SYMBOLS);
}

// run as a script, not imported by the test
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await writeFile(new URL(GENERATED, root), await generate());
  await writeFile(new URL(GENERATED_SYMBOLS, root), await generateSymbols());
  console.log(`wrote ${GENERATED} and ${GENERATED_SYMBOLS}`);
}
