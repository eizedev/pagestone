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
 * Characters that print nothing, such as a line break, a soft hyphen or a variation selector: no
 * font needs them.
 */
function invisible(code: number): boolean {
  return (
    code < 0x20 ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x2028 && code <= 0x202f) ||
    code === 0xad ||
    code === 0x34f ||
    (code >= 0x2060 && code <= 0x2069) ||
    (code >= 0xfe00 && code <= 0xfe0f) ||
    code === 0xfeff
  );
}

let printable: ReadonlySet<number> | undefined;

/**
 * The characters the bundled body font prints: those Inter has a glyph for, within the range of
 * a bundled subset. A subset's range is wider than its glyphs: Latin names U+2000-206F, but Inter
 * has no `‰` or `‡` there.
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

let symbolRules: string | undefined;

/**
 * The @font-face rules of the symbol font when the text has a character the body font cannot
 * print, else nothing: most documents need no symbol, and its faces add about 950 KB of HTML.
 */
export function symbolStylesheet(text: string): string {
  const body = bodyCharacters();
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (!body.has(code) && !invisible(code)) {
      symbolRules ??= SYMBOL_FACES.map((face) => fontFace(face, faceFile(face, "latin"))).join(
        "\n",
      );
      return symbolRules;
    }
  }
  return "";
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
