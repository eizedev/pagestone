// The bundled fonts as CSS: one @font-face rule per face and subset, each with its file as a data:
// address, since the print page loads nothing else (docs/concepts/printing.md). The files and
// their unicode ranges come from the Fontsource packages that faces.ts names.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parseFragment } from "parse5";
import { FACES, faceFile, SUBSETS, SYMBOL_FACES, type FontFace } from "./faces.ts";
import { interCharacters } from "./metrics.ts";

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

/** Whether the text has a character the body font cannot print. */
function lacksCharacter(text: string): boolean {
  const body = bodyCharacters();
  for (const character of text) {
    if (!body.has(character.codePointAt(0) ?? 0) && !INVISIBLE.test(character)) return true;
  }
  return false;
}

// a character reference as HTML writes it: `&rarr;`, `&#8594;` or `&#x2192;`; the browser also
// reads a numeric one without its `;`, and a named one only for Latin-1 letters
const REFERENCE = /&(?:#x[0-9a-f]+;?|#[0-9]+;?|[a-z][a-z0-9]*;)/giu;
// a character escape as CSS writes it: `\2192`
const CSS_ESCAPE = /\\([0-9a-f]{1,6})/giu;

/**
 * Whether the HTML writes a character the body font cannot print as a reference. A sanitised text
 * without tags keeps its references, and a template author may write `&rarr;` for an arrow. The
 * references are decoded by parse5, as the browser decodes them, once each.
 */
function referencesCharacter(html: string): boolean {
  const references = new Set(html.match(REFERENCE));
  if (references.size === 0) return false;
  const decoded = parseFragment([...references].join(" ")).childNodes.map((node) =>
    "value" in node ? node.value : "",
  );
  return lacksCharacter(decoded.join(""));
}

/**
 * Whether a template's CSS writes a character the body font cannot print as an escape, such as
 * `content: "\2192"`. It reads any backslash with hex digits, also outside a stylesheet: at
 * worst a document carries the symbol font it does not need.
 */
function escapesCharacter(source: string): boolean {
  for (const [, hex] of source.matchAll(CSS_ESCAPE)) {
    const code = parseInt(hex ?? "", 16);
    if (code <= 0x10ffff && lacksCharacter(String.fromCodePoint(code))) return true;
  }
  return false;
}

let symbolRules: string | undefined;

/**
 * The @font-face rules of the symbol font when the text, or a file `written` by hand, has a
 * character the body font cannot print, else nothing: most documents need no symbol, and its
 * faces add about 950 KB of HTML.
 */
export function symbolStylesheet(text: string, written: readonly string[] = []): string {
  const needs = (html: string) => lacksCharacter(html) || referencesCharacter(html);
  if (!needs(text) && !written.some((source) => needs(source) || escapesCharacter(source)))
    return "";
  symbolRules ??= SYMBOL_FACES.map((face) => fontFace(face, faceFile(face, "latin"))).join("\n");
  return symbolRules;
}

/** The faces of the body font: what a diagram's text is measured and printed in. */
export const BODY_FACES: readonly FontFace[] = [FACES.regular, FACES.bold];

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
