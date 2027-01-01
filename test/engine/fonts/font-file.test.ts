// Reading a font file (font-file.ts, tables.ts, characters.ts): each format gives the same family,
// weight and widths, and a file that is no usable font gives one sentence, whatever its bytes are.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { brotliCompressSync, constants, deflateSync } from "node:zlib";
import { readFont } from "../../../src/engine/fonts/font-file.ts";
import { FontFileError, fontTables, tableOf } from "../../../src/engine/fonts/tables.ts";
import { fontFile, FORMATS } from "./own.ts";

/** What is wrong with the font in `content`. */
function problemOf(content: Uint8Array): string {
  try {
    readFont(content);
  } catch (error) {
    assert.ok(error instanceof FontFileError, String(error));
    return error.message;
  }
  return "none";
}

/** Where the entry of `tag` stands in the list of tables of a TTF or OTF file. */
const entryOf = (font: Buffer, tag: string) => font.indexOf(tag, 12, "latin1");

/** The TTF font with another content of the table `tag`. */
function withTable(font: Buffer, tag: string, content: Buffer): Buffer {
  const entry = entryOf(font, tag);
  font.writeUInt32BE(font.length, entry + 8);
  font.writeUInt32BE(content.length, entry + 12);
  return Buffer.concat([font, content]);
}

/** The font with the table `tag` under a name no reader looks for. */
function without(tag: string): Buffer {
  const font = fontFile("boxes-regular.ttf");
  font.write("none", entryOf(font, tag), "latin1");
  return font;
}

suite("reading a font file", () => {
  for (const format of FORMATS) {
    test(`reads ${format}: family, weight and widths`, () => {
      const regular = readFont(fontFile(`boxes-regular.${format}`));
      const bold = readFont(fontFile(`boxes-bold.${format}`));
      const { family, weight, italic } = regular;
      assert.deepEqual([family, weight, italic], [`Boxes ${format.toUpperCase()}`, 400, false]);
      assert.deepEqual([bold.family, bold.weight], [family, 700]);
      assert.equal(regular.format, format);
      const width = (text: string) => regular.widths.get(text.codePointAt(0) ?? 0);
      assert.deepEqual([width("A"), width("7"), width("ß"), width(" ")], [0.9, 0.9, 0.9, 0.45]);
      assert.equal(bold.widths.get(65), 1);
      // the sign for a missing character is no character of the font
      assert.equal(width("Ł"), undefined);
    });
  }

  test("reads the italic bit", () => {
    const font = fontFile("boxes-regular.ttf");
    const style = font.readUInt32BE(entryOf(font, "OS/2") + 8);
    font.writeUInt16BE(1, style + 62);
    assert.equal(readFont(font).italic, true);
  });

  test("refuses what no PDF can print in, and says why", () => {
    assert.match(problemOf(fontFile("boxes-variable.ttf")), /^It is a variable font/);
    assert.match(problemOf(Buffer.from("ttcf and more")), /^It is a collection of fonts/);
    assert.match(problemOf(Buffer.from("no font")), /^It is no TTF, OTF, WOFF or WOFF2 font/);
    assert.match(problemOf(Buffer.alloc(0)), /^It is no TTF/);
    assert.match(problemOf(without("glyf")), /no outlines/);
    for (const tag of ["cmap", "hmtx", "name", "OS/2"]) {
      assert.match(problemOf(without(tag)), new RegExp(`lacks the table ${tag}`));
    }
  });

  test("refuses a family a design cannot name", () => {
    const font = fontFile("boxes-regular.ttf");
    const name = Buffer.from("Boxes", "utf16le").swap16();
    for (let at = font.indexOf(name); at !== -1; at = font.indexOf(name, at + 1)) {
      font.writeUInt16BE(";".charCodeAt(0), at + 2);
    }
    assert.match(problemOf(font), /a name a design cannot use/);
  });
});

suite("a damaged font file", () => {
  for (const format of FORMATS) {
    test(`gives a sentence for ${format}, wherever it was cut off or changed`, () => {
      const whole = fontFile(`boxes-regular.${format}`);
      const step = Math.max(1, Math.floor(whole.length / 200));
      for (let length = 0; length < whole.length - 4; length += step) {
        // what cuts only the padding or an outline may still read
        problemOf(whole.subarray(0, length));
      }
      assert.notEqual(problemOf(whole.subarray(0, whole.length / 3)), "none");
      for (let at = 0; at < whole.length; at += step) {
        const changed = Buffer.from(whole);
        changed[at] = (changed[at] ?? 0) ^ 0xff;
        problemOf(changed);
      }
    });
  }

  test("with a table that ends past the file is refused, not read short", () => {
    const font = fontFile("boxes-regular.ttf");
    // the outlines are never read, so only their place tells
    const entry = entryOf(font, "glyf");
    font.writeUInt32BE(font.length, entry + 12);
    assert.match(problemOf(font), /damaged or incomplete/);
  });
});

suite("a font file that unpacks to more than it says", () => {
  test("is not unpacked beyond what a font may hold", () => {
    const font = fontFile("boxes-regular.woff");
    // the unpacked length of the first table
    font.writeUInt32BE(0xffff_ffff, 44 + 12);
    assert.match(problemOf(font), /too large once it is unpacked/);
  });

  test("is not unpacked beyond what each table says, in WOFF", () => {
    // the one table is a small bomb: 16 MiB of zeros that say they are one byte more than packed
    const bomb = deflateSync(Buffer.alloc(16 * 1024 * 1024), { level: 9 });
    const woff = Buffer.alloc(44 + 20);
    woff.write("wOFF", 0, "latin1");
    woff.writeUInt16BE(1, 12);
    woff.write("glyf", 44, "latin1");
    woff.writeUInt32BE(woff.length, 48);
    woff.writeUInt32BE(bomb.length, 52);
    woff.writeUInt32BE(bomb.length + 1, 56);
    assert.throws(() => fontTables(Buffer.concat([woff, bomb])), /damaged or incomplete/);
  });

  test("is not unpacked beyond the limit of a file, in WOFF2", () => {
    const bomb = brotliCompressSync(Buffer.alloc(65 * 1024 * 1024), {
      params: { [constants.BROTLI_PARAM_QUALITY]: 4 },
    });
    const woff2 = Buffer.alloc(48 + 2);
    woff2.write("wOF2", 0, "latin1");
    woff2.writeUInt16BE(1, 12);
    woff2.writeUInt32BE(bomb.length, 20);
    // the table `cmap` as it is, one byte long
    woff2.writeUInt8(1, 49);
    assert.throws(() => fontTables(Buffer.concat([woff2, bomb])), /damaged or incomplete/);
    const small = brotliCompressSync(Buffer.alloc(1));
    woff2.writeUInt32BE(small.length, 20);
    assert.equal(fontTables(Buffer.concat([woff2, small])).tables.get("cmap")?.length, 1);
  });
});

/** A table cmap with one list of Windows in `format`, 4 or 12, and `bytes` for its entries. */
function cmapTable(format: 4 | 12, bytes: number): Buffer {
  const table = Buffer.alloc(12 + 16 + bytes);
  table.writeUInt16BE(1, 2);
  table.writeUInt16BE(3, 4);
  table.writeUInt16BE(format === 12 ? 10 : 1, 6);
  table.writeUInt32BE(12, 8);
  table.writeUInt16BE(format, 12);
  return table;
}

/** The boxes with a list, in format 12, that gives each code up to `last` a glyph of its own. */
const listingTo = (last: number) => {
  const table = cmapTable(12, 12);
  table.writeUInt32BE(1, 24);
  table.writeUInt32BE(0x20, 28);
  table.writeUInt32BE(last, 32);
  table.writeUInt32BE(1, 36);
  return withTable(fontFile("boxes-regular.ttf"), "cmap", table);
};

suite("a font file with endless lists", () => {
  test("with a list of more characters than Unicode has is refused at once", () => {
    const groups = 2_000;
    const table = cmapTable(12, groups * 12);
    table.writeUInt32BE(groups, 24);
    for (let i = 0; i < groups; i++) table.writeUInt32BE(0x10ffff, 28 + i * 12 + 4);
    const font = withTable(fontFile("boxes-regular.ttf"), "cmap", table);
    assert.match(problemOf(font), /list of characters is damaged/);
  });

  test("with a list that gives every code of Unicode a glyph is refused, not kept", () => {
    assert.match(problemOf(listingTo(0x10ffff)), /list of characters is damaged/);
    // characters whose glyph the font does not have are none of its own
    const glyphs = tableOf(fontTables(fontFile("boxes-regular.ttf")), "maxp").readUInt16BE(4);
    assert.equal(readFont(listingTo(0xffff)).widths.size, glyphs - 1);
  });

  test("with a list for the first plane that repeats its characters is refused at once", () => {
    const segments = 2_000;
    const table = cmapTable(4, segments * 8);
    table.writeUInt16BE(segments * 2, 18);
    // each from character 0 to the last one
    for (let i = 0; i < segments; i++) table.writeUInt16BE(0xfffe, 26 + i * 2);
    const font = withTable(fontFile("boxes-regular.ttf"), "cmap", table);
    const before = process.cpuUsage();
    assert.match(problemOf(font), /list of characters is damaged/);
    assert.ok(process.cpuUsage(before).user < 1_000_000, "it took more than a second");
  });

  test("with thousands of names that share one text is read without a copy for each", () => {
    const names = 60_000;
    const table = Buffer.alloc(6 + names * 12);
    table.writeUInt16BE(names, 2);
    for (let i = 0; i < names; i++) {
      const record = 6 + i * 12;
      table.writeUInt16BE(3, record);
      table.writeUInt16BE(0x409, record + 4);
      // every second one is the family, the others have a number each
      table.writeUInt16BE(i % 2 === 0 ? 1 : i, record + 6);
      // every record points to the same bytes: the start of the table itself
      table.writeUInt16BE(60_000, record + 8);
    }
    const font = withTable(fontFile("boxes-regular.ttf"), "name", table);
    const before = { heap: process.memoryUsage().heapUsed, cpu: process.cpuUsage() };
    assert.match(problemOf(font), /a name a design cannot use/);
    assert.ok(process.memoryUsage().heapUsed - before.heap < 50e6, "it kept the names");
    assert.ok(process.cpuUsage(before.cpu).user < 250_000, "it decoded every name");
  });
});
