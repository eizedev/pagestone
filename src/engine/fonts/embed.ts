// The bundled fonts as CSS: one @font-face rule per face and subset, each with its file as a data:
// address, since the print page loads nothing else (docs/concepts/printing.md). The files and
// their unicode ranges come from the Fontsource packages that faces.ts names.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { FACES, faceFile, SUBSETS, type FontFace } from "./faces.ts";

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

function faceRules(face: FontFace): string[] {
  const ranges = unicodeRanges(face);
  return SUBSETS.map((subset) => {
    const data = readFileSync(require.resolve(faceFile(face, subset))).toString("base64");
    return [
      "@font-face {",
      `  font-family: ${JSON.stringify(face.family)};`,
      "  font-style: normal;",
      `  font-weight: ${String(face.weight)};`,
      `  src: url(data:font/woff;base64,${data}) format("woff");`,
      `  unicode-range: ${ranges[subset]};`,
      "}",
    ].join("\n");
  });
}

/** The faces of the body font: what a diagram's text is measured and printed in. */
export const BODY_FACES: readonly FontFace[] = [FACES.regular, FACES.bold];

const ALL_FACES: readonly FontFace[] = Object.values(FACES);

const stylesheets = new Map<readonly FontFace[], string>();

/** The @font-face rules of the faces, every bundled face by default; each list is read once. */
export function fontStylesheet(faces: readonly FontFace[] = ALL_FACES): string {
  let css = stylesheets.get(faces);
  if (css === undefined) {
    css = faces.flatMap(faceRules).join("\n");
    stylesheets.set(faces, css);
  }
  return css;
}
