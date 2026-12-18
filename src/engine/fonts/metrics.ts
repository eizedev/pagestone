// How wide a text is in the body font, for code that lays out text without a browser: charts
// rendered on the server measure their labels here, so a label takes the room it takes on the
// printed page. The widths come from Inter's own files (generated/inter.ts, `npm run fonts`).
import { inter } from "./generated/inter.ts";

/** Widths in em by character, from the `first:width,...;` runs of the generated file. */
function decode(runs: string): ReadonlyMap<number, number> {
  const widths = new Map<number, number>();
  for (const run of runs.split(";")) {
    const [first = "", list = ""] = run.split(":");
    list.split(",").forEach((width, i) => {
      widths.set(Number(first) + i, Number(width) / inter.unitsPerEm);
    });
  }
  return widths;
}

const faces = { regular: decode(inter.regular), bold: decode(inter.bold) } as const;

/** The characters Inter has a glyph for, in its bundled subsets. */
export const interCharacters = (): Iterable<number> => faces.regular.keys();

/** Inter's face for a weight: 600 and above print in the bold face the templates embed. */
export type FaceWeight = keyof typeof faces;

/**
 * A character Inter does not have, such as a Chinese one, prints in a fallback font. It counts as
 * one em wide, which is as wide as such characters are in most fonts. A Greek or Cyrillic letter
 * prints in DejaVu Sans, mostly narrower, a few bold ones wider (#389).
 */
const MISSING_EM = 1;

/** The width of a line of text in Inter, in the unit of `size`. Kerning is not counted. */
export function textWidth(text: string, size: number, weight: FaceWeight): number {
  const widths = faces[weight];
  let em = 0;
  for (const character of text) {
    em += widths.get(character.codePointAt(0) ?? 0) ?? MISSING_EM;
  }
  return em * size;
}
