// The bundled fonts as CSS: one @font-face rule per face and subset, each with its file as a data:
// address, since the print page loads nothing else (docs/concepts/printing.md). The files and
// their unicode ranges come from the Fontsource packages that faces.ts names.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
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

// the named references every HTML author writes for text the body font has
const PLAIN_NAMES = new Set(["amp", "lt", "gt", "quot", "apos", "nbsp"]);
const NUMERIC_REFERENCE = /&#(?:x([0-9a-f]{1,6})|([0-9]{1,7}));?/giu;
const CSS_ESCAPE = /\\([0-9a-f]{1,6})/giu;
const NAMED_REFERENCE = /&([a-z][a-z0-9]*);/giu;

/**
 * Whether a file written by hand, such as a template's Liquid or CSS, writes a character the body
 * font cannot print as a reference: `&#10003;`, `&#x2713;` or `\2713` in CSS. A named reference
 * such as `&rarr;` counts unless it is one of the plain ones: the names are not resolved here,
 * and a needless symbol font costs only bytes.
 */
function referencesCharacter(source: string): boolean {
  const codes = [
    ...[...source.matchAll(NUMERIC_REFERENCE)].map(([, hex, decimal]) =>
      hex === undefined ? Number(decimal) : parseInt(hex, 16),
    ),
    ...[...source.matchAll(CSS_ESCAPE)].map(([, hex]) => parseInt(hex ?? "", 16)),
  ].filter((code) => code <= 0x10ffff);
  return (
    lacksCharacter(String.fromCodePoint(...codes)) ||
    [...source.matchAll(NAMED_REFERENCE)].some(
      ([, name]) => !PLAIN_NAMES.has(name?.toLowerCase() ?? ""),
    )
  );
}

let symbolRules: string | undefined;

/**
 * The @font-face rules of the symbol font when the text, or a file `written` by hand, has a
 * character the body font cannot print, else nothing: most documents need no symbol, and its
 * faces add about 950 KB of HTML.
 */
export function symbolStylesheet(text: string, written: readonly string[] = []): string {
  if (
    !lacksCharacter(text) &&
    !written.some((source) => lacksCharacter(source) || referencesCharacter(source))
  )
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
