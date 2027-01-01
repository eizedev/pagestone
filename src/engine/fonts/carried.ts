// Which of the operator's fonts a document and its drawings carry as copies: those they print a
// character in, and in the drawings no more than fits. What a design names is in in-use.ts.
import { cssName } from "../tokens/css.ts";
import type { OperatorFont } from "./font-file.ts";
import type { FontsInUse } from "./in-use.ts";
import { charactersOf } from "./written.ts";

/**
 * A drawing of a document, and how many times it prints: an SVG from outside, which names in its text
 * the fonts it prints in, or the source of a diagram, which Mermaid draws in the body text's list.
 */
export interface Drawing {
  readonly kind: "svg" | "diagram";
  readonly text: string;
  readonly copies?: number;
}

/** The most bytes of an operator's font that a drawing takes: each drawing carries its own copy. */
export const DRAWING_FONT_BYTES = 1024 * 1024;

/**
 * The most bytes of the operator's fonts that all drawings of a document carry together. As base64
 * in base64 they take 1.8 times as much of the HTML: 14 MiB of the 64 MiB a template may write.
 * @internal exported for its test, which fills it to the last copy.
 */
export const DRAWN_FONTS_BYTES = 8 * 1024 * 1024;

/**
 * The families among `fonts`, in lower case, that print one of the `characters` in the list `names`: the
 * first of the list that has a character prints it. The bundled fonts are left out of account, so a
 * family behind one of them may come along without need.
 */
function printingFamilies(
  names: readonly string[],
  fonts: readonly OperatorFont[],
  characters: ReadonlySet<number>,
): ReadonlySet<string> {
  const left = new Set(characters);
  const printing = new Set<string>();
  for (const name of names) {
    const files = fonts.filter(({ family }) => family.toLowerCase() === name.toLowerCase());
    if (files.length === 0) continue;
    for (const code of left) {
      const having = files.filter(({ widths }) => widths.has(code)).length;
      if (having > 0) printing.add(name.toLowerCase());
      // one that the bold file lacks prints in a later family where the text is bold
      if (having === files.length) left.delete(code);
    }
  }
  return printing;
}

/** The properties Pagestone's own styles read a font list from; a template may read others. */
export const OWN_PROPERTIES = ["body", "mono"].map((role) => cssName(["font", "family", role]));

/**
 * The operator's fonts a document prints in: of each list its styles read, the families that print one
 * of its characters, and those a template names itself. Every document carries its fonts once, so what
 * a design only names costs nothing.
 */
export function documentFonts(
  { named, lists }: Pick<FontsInUse, "named" | "lists">,
  text: string,
  written: readonly string[],
): readonly OperatorFont[] {
  const characters = charactersOf(text, written);
  const files = written.map((file) => file.toLowerCase());
  const printing = new Set(
    lists
      .filter(
        ({ property }) =>
          OWN_PROPERTIES.includes(property) ||
          files.some((file) => file.includes(property.toLowerCase())),
      )
      .flatMap(({ names }) => [...printingFamilies(names, named, characters)]),
  );
  return named.filter(({ family }) => {
    const name = family.toLowerCase();
    return printing.has(name) || files.some((file) => file.includes(name));
  });
}

/**
 * How many of the `drawings` carry each of the body text's families, those none prints in left out. An
 * SVG carries the families it names. Every diagram names the whole list, so it carries each family that
 * any drawing of the report needs.
 */
function copiesOf(
  families: readonly string[],
  fonts: readonly (OperatorFont | undefined)[],
  drawings: readonly Drawing[],
): ReadonlyMap<string, number> {
  const files = fonts.filter((font) => font !== undefined);
  const diagrams = drawings.filter(({ kind }) => kind === "diagram");
  const characters = new Set<number>();
  for (const { text } of diagrams) {
    // Mermaid writes a reference as `#9829;` or `#quot;`
    for (const html of [text, text.replaceAll("#", "&#"), text.replaceAll("#", "&")]) {
      for (const code of charactersOf(html)) characters.add(code);
    }
  }
  const printing = printingFamilies(families, files, characters);
  const svgs = drawings.filter(({ kind }) => kind === "svg");
  const sources = svgs.map(({ text, copies = 1 }) => ({ text: text.toLowerCase(), copies }));
  const found = new Map<string, number>();
  for (const name of families) {
    const named = sources
      .filter(({ text }) => text.includes(name))
      .reduce((sum, { copies }) => sum + copies, 0);
    if (named > 0 || printing.has(name)) found.set(name, named + diagrams.length);
  }
  return found;
}

/**
 * The fonts of the body text that the `drawings` carry, decided before the first is drawn or copied: a
 * diagram is measured in the font it prints in, and all drawings of a report look alike. A family
 * counts with all its files, for each drawing that prints in it or names it, and the design's first families come
 * first, up to DRAWN_FONTS_BYTES.
 */
export function drawnFonts(
  { regular, bold }: FontsInUse["body"],
  drawings: readonly Drawing[],
): Pick<FontsInUse, "drawn" | "leftOut"> {
  const families = new Map<string, Set<OperatorFont>>();
  for (const font of [...regular, ...bold]) {
    if (font === undefined) continue;
    const name = font.family.toLowerCase();
    families.set(name, (families.get(name) ?? new Set()).add(font));
  }
  const copies = copiesOf([...families.keys()], [...regular, ...bold], drawings);
  const drawn = new Set<OperatorFont>();
  const leftOut: string[] = [];
  let left = DRAWN_FONTS_BYTES;
  for (const [name, files] of families) {
    const sizes = [...files].map(({ content }) => content.length);
    // a family prints whole or not at all: without its regular file, all text would print in bold
    if (sizes.some((size) => size > DRAWING_FONT_BYTES)) continue;
    const times = copies.get(name);
    // no drawing prints in it
    if (times === undefined) continue;
    const bytes = times * sizes.reduce((sum, size) => sum + size, 0);
    if (bytes > left) {
      // the next family of the design that fits prints instead, the bundled one at the latest
      leftOut.push([...files][0]?.family ?? name);
      continue;
    }
    left -= bytes;
    for (const font of files) drawn.add(font);
  }
  return { drawn, leftOut };
}
