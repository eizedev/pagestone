// The bundled fonts as CSS: one @font-face rule per face and subset, each with its file as a data:
// address, since the print page loads nothing else (docs/concepts/printing.md). The files and
// their unicode ranges come from the Fontsource packages that faces.ts names.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { documentFonts } from "./carried.ts";
import { FACES, faceFile, SUBSETS, SYMBOL_FACES, type FontFace } from "./faces.ts";
import { dejavu } from "./generated/dejavu.ts";
import type { OperatorFont } from "./font-file.ts";
import { fontsInUse } from "./in-use.ts";
import { interCharacters } from "./metrics.ts";
import { escaped, referenced } from "./written.ts";

const require = createRequire(import.meta.url);

// a unicode-range as Fontsource writes it: `U+0000-00FF,U+0131,...`; nothing else reaches the CSS
const UNICODE_RANGE = /^U\+[0-9A-F]{1,6}(-[0-9A-F]{1,6})?(,U\+[0-9A-F]{1,6}(-[0-9A-F]{1,6})?)*$/;

/** The unicode range of each subset of a package, from its unicode.json. */
function unicodeRanges(face: FontFace): Record<(typeof SUBSETS)[number], string> {
  const ranges = JSON.parse(
    readFileSync(require.resolve(`${face.package}/unicode.json`), "utf8"),
  ) as Record<string, unknown>;
  return Object.fromEntries(
    SUBSETS.map((subset) => {
      const range = Object.hasOwn(ranges, subset) ? ranges[subset] : undefined;
      if (typeof range !== "string" || !UNICODE_RANGE.test(range)) {
        throw new Error(`${face.package} has no unicode range for ${subset}`);
      }
      return [subset, range];
    }),
  ) as Record<(typeof SUBSETS)[number], string>;
}

/** A subset's unicode range as intervals of code points. */
function intervals(range: string): [number, number][] {
  return range.split(",").map((part) => {
    const [first = "", last = first] = part.slice(2).split("-");
    return [parseInt(first, 16), parseInt(last, 16)];
  });
}

/** One @font-face rule with its file as a data: address, limited to `range` when given. */
function fontFace(face: FontFace, file: string, range?: string): string {
  const data = readFileSync(require.resolve(file)).toString("base64");
  return [
    "@font-face {",
    `  font-family: ${JSON.stringify(face.family)};`,
    "  font-style: normal;",
    `  font-weight: ${String(face.weight)};`,
    `  src: url(data:font/woff;base64,${data}) format("woff");`,
    ...(range === undefined ? [] : [`  unicode-range: ${range};`]),
    "}",
  ].join("\n");
}

interface Rule {
  readonly css: string;
  readonly covers: [number, number][];
}

const rules = new Map<string, Rule>();

/** The @font-face rule of a face in one subset, read once. */
function rule(face: FontFace, subset: (typeof SUBSETS)[number]): Rule {
  const file = faceFile(face, subset);
  let found = rules.get(file);
  if (found === undefined) {
    const range = unicodeRanges(face)[subset];
    found = { css: fontFace(face, file, range), covers: intervals(range) };
    rules.set(file, found);
  }
  return found;
}

/** Whether the text has a character in one of the intervals. */
function uses(text: string, covers: [number, number][]): boolean {
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (covers.some(([first, last]) => code >= first && code <= last)) return true;
  }
  return false;
}

/**
 * Characters that print nothing, so no font needs them: controls, spaces and separators, and what
 * Unicode calls default ignorable, such as a soft hyphen, a joiner or a variation selector.
 */
const INVISIBLE = /^[\p{Cc}\p{Z}\p{Default_Ignorable_Code_Point}]$/u;

let printable: ReadonlySet<number> | undefined;

/**
 * The characters the bundled body font prints: those Inter has a glyph for, within the range of
 * a bundled subset. The font has glyphs outside those ranges, which the browser never takes from
 * it. And a range is wider than the glyphs in it: Latin names U+2000-206F, but Inter has no `‰`.
 */
function bodyCharacters(): ReadonlySet<number> {
  printable ??= new Set(
    [...interCharacters()].filter((code) =>
      SUBSETS.some((subset) =>
        rule(FACES.regular, subset).covers.some(([first, last]) => code >= first && code <= last),
      ),
    ),
  );
  return printable;
}

/** Adds to `into` each visible character of the text the body font cannot print. */
function lacking(text: string, into: Set<number>): void {
  const body = bodyCharacters();
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (!body.has(code) && !INVISIBLE.test(character)) into.add(code);
  }
}

/**
 * Code points that are no character: unassigned ones and halves of a surrogate pair. A CSS escape
 * read outside a stylesheet, such as `\added` in a comment, can make one; no font is missing it.
 */
const NO_CHARACTER = /^[\p{Cn}\p{Cs}]$/u;

let symbols: ReadonlySet<number> | undefined;

/** The characters the symbol font has, from the `first-last` runs of the generated file. */
function symbolCharacters(): ReadonlySet<number> {
  if (symbols === undefined) {
    const found = new Set<number>();
    for (const run of dejavu.split(",")) {
      const [first = 0, last = first] = run.split("-").map(Number);
      for (let code = first; code <= last; code++) found.add(code);
    }
    symbols = found;
  }
  return symbols;
}

/** What a document needs of the fonts beyond the body font. */
export interface FontNeeds {
  /** Whether it prints a character the body font cannot print, so it needs the symbol font. */
  readonly symbols: boolean;
  /**
   * How many different characters it prints that neither a bundled font has nor one of the operator's
   * in use: they print in a font of the machine.
   */
  readonly missing: number;
}

/**
 * What the text, and the files `written` by hand, need of the fonts beyond the body font: the
 * characters they print, written as themselves, as references or, in a file, as CSS escapes.
 */
export function fontNeeds(text: string, written: readonly string[] = []): FontNeeds {
  const lacked = new Set<number>();
  for (const html of [text, ...written]) {
    lacking(html, lacked);
    lacking(referenced(html), lacked);
  }
  for (const source of written) lacking(escaped(source), lacked);
  const symbol = symbolCharacters();
  const own = fontsInUse()?.named ?? [];
  const missing = [...lacked].filter(
    (code) =>
      !symbol.has(code) &&
      !own.some(({ widths }) => widths.has(code)) &&
      !NO_CHARACTER.test(String.fromCodePoint(code)),
  ).length;
  return { symbols: lacked.size > 0, missing };
}

let symbolRules: string | undefined;

/**
 * The @font-face rules of the symbol font when a document needs it, else nothing: most documents
 * need no symbol, and its faces add about 950 KB of HTML.
 */
export function symbolStylesheet(needs: FontNeeds): string {
  if (!needs.symbols) return "";
  symbolRules ??= SYMBOL_FACES.map((face) => fontFace(face, faceFile(face, "latin"))).join("\n");
  return symbolRules;
}

/**
 * The @font-face rules of the faces, every bundled face by default. With a text, only the subsets
 * it has a character of: an image carries its fonts itself, and most need Latin alone.
 */
export function fontStylesheet(
  faces: readonly FontFace[] = Object.values(FACES),
  text?: string,
): string {
  return faces
    .flatMap((face) => SUBSETS.map((subset) => rule(face, subset)))
    .filter(({ covers }) => text === undefined || uses(text, covers))
    .map(({ css }) => css)
    .join("\n");
}

/** What an SVG holds that prints text in bold, in an attribute or in CSS. */
const BOLD = /bold|weight|\b[6-9]00\b/i;

/** What `format()` of CSS calls each kind of file. */
const CSS_FORMAT = { ttf: "truetype", otf: "opentype", woff: "woff", woff2: "woff2" } as const;

/** The rule of each font of the operator's, kept as long as the font: its file is large. */
const ownRules = new WeakMap<OperatorFont, string>();

/** One @font-face rule with an operator's font as a data: address. */
function ownRule(font: OperatorFont): string {
  let css = ownRules.get(font);
  if (css === undefined) {
    const { family, italic, weight, format, content } = font;
    const address = `data:font/${format};base64,${content.toString("base64")}`;
    css = [
      "@font-face {",
      `  font-family: ${JSON.stringify(family)};`,
      `  font-style: ${italic ? "italic" : "normal"};`,
      `  font-weight: ${String(weight)};`,
      `  src: url(${address}) format("${CSS_FORMAT[format]}");`,
      "}",
    ].join("\n");
    ownRules.set(font, css);
  }
  return css;
}

/**
 * The @font-face rules of the operator's fonts a document prints in: `text`, its HTML, in the template
 * of the files `written`. They stand after the bundled ones, so a file of the operator's with the family
 * of a bundled font prints instead of it.
 */
export function ownStylesheet(text: string, written: readonly string[]): string {
  const inUse = fontsInUse();
  return inUse === undefined ? "" : documentFonts(inUse, text, written).map(ownRule).join("\n");
}

/** The faces of the body font: what a diagram's text is measured and printed in. */
const BODY_FACES: readonly FontFace[] = [FACES.regular, FACES.bold];

/**
 * The @font-face rules of the body font, regular and bold, for what does not see the document's own:
 * the page that draws a diagram, and an image. With an image's `text` and `source`, only what it
 * needs: the subsets of the bundled font, and of the operator's fonts those its SVG names.
 */
export function bodyStylesheet(image?: { readonly text: string; readonly source: string }): string {
  const { body, drawn } = fontsInUse() ?? {};
  const { regular = [], bold = [] } = body ?? {};
  const source = image?.source.toLowerCase() ?? "";
  const faces = new Set([...regular, ...(image === undefined || BOLD.test(source) ? bold : [])]);
  const own = [...faces].filter(
    (font) =>
      font !== undefined &&
      drawn?.has(font) === true &&
      (image === undefined ||
        (image.text.trim() !== "" && source.includes(font.family.toLowerCase()))),
  ) as OperatorFont[];
  return [fontStylesheet(BODY_FACES, image?.text), ...own.map(ownRule)].filter(Boolean).join("\n");
}
