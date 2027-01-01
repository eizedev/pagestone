// The characters a text prints, also where it does not write them as themselves: as a reference of
// HTML, or as an escape of CSS. What a document needs of its fonts is read from them (embed.ts,
// in-use.ts).
import { parseFragment } from "parse5";

// a character reference as HTML writes it: `&rarr;`, `&#8594;` or `&#x2192;`; the browser also
// reads a numeric one without its `;`, and a named one only for Latin-1 letters
const REFERENCE = /&(?:#x[0-9a-f]+;?|#[0-9]+;?|[a-z][a-z0-9]*;)/giu;
// a character escape as CSS writes it: `\2192`
const CSS_ESCAPE = /\\([0-9a-f]{1,6})/giu;

/**
 * The characters the HTML writes as references. A sanitised text without tags keeps its references,
 * and a template author may write `&rarr;` for an arrow. The references are decoded by parse5, as the
 * browser decodes them, once each.
 */
export function referenced(html: string): string {
  // one by one: a list of them all would hold each as often as it stands there
  const references = new Set<string>();
  for (const [reference] of html.matchAll(REFERENCE)) references.add(reference);
  if (references.size === 0) return "";
  return parseFragment([...references].join(" "))
    .childNodes.map((node) => ("value" in node ? node.value : ""))
    .join("");
}

/**
 * The characters a template's CSS writes as escapes, such as `content: "\2192"`. It reads any backslash
 * with hex digits, also outside a stylesheet: at worst a document carries a font it does not need.
 */
export function escaped(source: string): string {
  return [...source.matchAll(CSS_ESCAPE)]
    .map(([, hex = ""]) => parseInt(hex, 16))
    .filter((code) => code <= 0x10ffff)
    .map((code) => String.fromCodePoint(code))
    .join("");
}

/** The characters of every language's text and of numbers, which a page may print by itself. */
const ASCII = Array.from({ length: 0x5e }, (_, i) => 0x21 + i);

/** The code points `html`, and the files `written` by hand, print; ASCII always. */
export function charactersOf(html: string, written: readonly string[] = []): ReadonlySet<number> {
  const found = new Set(ASCII);
  for (const text of [
    html,
    ...written,
    ...[html, ...written].map(referenced),
    ...written.map(escaped),
  ]) {
    for (const [character] of text.matchAll(/[^\0-\x7f]/gu))
      found.add(character.codePointAt(0) ?? 0);
  }
  // a style may turn letters into capitals
  for (const code of [...found]) {
    for (const letter of String.fromCodePoint(code).toUpperCase()) {
      found.add(letter.codePointAt(0) ?? code);
    }
  }
  return found;
}
