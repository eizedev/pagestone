// How wide a text is in the body font, for code that lays out text without a browser: charts
// rendered on the server measure their labels here, so a label takes the room it takes on the
// printed page. Inter's widths come from its own files (generated/inter.ts, `npm run fonts`), those of
// an operator's font from its file (font-file.ts).
import { inter } from "./generated/inter.ts";
import { fontsInUse, type FaceWeight } from "./in-use.ts";

export type { FaceWeight };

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

/**
 * A character no font of the text has, such as a Chinese one, prints in a fallback font. It counts
 * as one em wide, which is as wide as such characters are in most fonts. A Greek or Cyrillic letter
 * prints in DejaVu Sans, mostly narrower, a few bold ones wider (#389).
 */
const MISSING_EM = 1;

/** How wide the character `code` prints in the body font of the document that renders, in ems. */
function widthOf(code: number, weight: FaceWeight): number | undefined {
  for (const font of fontsInUse()?.body[weight] ?? [undefined]) {
    const width = (font === undefined ? faces[weight] : font.widths).get(code);
    if (width !== undefined) return width;
  }
  return undefined;
}

/**
 * The width of a line of text in the body font, in the unit of `size`: Inter, or the operator's own
 * font the document prints in (in-use.ts). Kerning is not counted. A bold face the browser makes from
 * a regular one is as wide as that one.
 */
export function textWidth(text: string, size: number, weight: FaceWeight): number {
  let em = 0;
  for (const character of text) em += widthOf(character.codePointAt(0) ?? 0, weight) ?? MISSING_EM;
  return em * size;
}

/**
 * A tabular figure of Inter in ems, its hyphen and minus sign too: 6.14pt at 9.5pt in bold,
 * measured in Chromium, and a little less in regular. A proportional "0" is 0.63 em, a hyphen 0.47
 * (#447).
 */
const TABULAR_FIGURE_EM = 0.646;

/** What prints at the tabular width in a number cell, in any script's figures. */
const TABULAR = Array.from("0123456789-−", (character) => character.codePointAt(0) ?? 0);

/**
 * The most a tabular figure, a hyphen or a minus sign takes in the body font, in ems. A font of the
 * operator's may have tabular figures or print its usual ones: none is wider than its widest.
 */
export function tabularWidth(weight: FaceWeight): number {
  const [font] = fontsInUse()?.body[weight] ?? [];
  if (font === undefined) return TABULAR_FIGURE_EM;
  return Math.max(...TABULAR.map((code) => font.widths.get(code) ?? TABULAR_FIGURE_EM));
}
