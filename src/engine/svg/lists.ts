/**
 * Lists in CSS that a drawing may hold only short: a dash array and a list of shadows are drawn
 * again wherever their element is drawn and inherited, which the drawing cost does not follow for
 * CSS. Drawings use a few entries.
 */

/** The most entries of a dash array or of a list of shadows. */
const MOST_LIST_ENTRIES = 64;
/** A list property and its value up to the end of its declaration; not preceded by a name part. */
const LIST_PROPERTY = /(?<![\w-])(stroke-dasharray|text-shadow)\s*:([^;}]*)/gi;
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)/g;

/**
 * CSS with each comment read as a space, as Chromium reads it, also between a name and its colon;
 * quoted strings are kept, so a comment's marks inside one stay text. One pass over the text.
 */
function withoutComments(css: string): string {
  let out = "";
  let quote = "";
  for (let at = 0; at < css.length; at += 1) {
    const char = css.charAt(at);
    if (quote !== "") {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "/" && css.charAt(at + 1) === "*") {
      const end = css.indexOf("*/", at + 2);
      at = end === -1 ? css.length : end + 1;
      out += " ";
      continue;
    }
    out += char;
  }
  return out;
}

/** The shadows of a list: its commas outside functions, such as a colour's, plus one. */
function shadowsOf(value: string): number {
  let shadows = 1;
  let depth = 0;
  for (const char of value) {
    if (char === "(") depth += 1;
    else if (char === ")") depth = Math.max(0, depth - 1);
    else if (char === "," && depth === 0) shadows += 1;
  }
  return shadows;
}

/** The entries of a dash array (its numbers) or of a list of shadows. */
function entriesOf(property: string, value: string): number {
  // a custom property could hold any part of the list, and several could be joined
  if (/var\(/i.test(value)) return Infinity;
  return property.toLowerCase() === "text-shadow"
    ? shadowsOf(value)
    : (value.match(NUMBER)?.length ?? 0);
}

/** Whether CSS text, or a presentation attribute `name`, holds a list longer than drawings use. */
export function longList(text: string, name = ""): boolean {
  if (name === "stroke-dasharray") return entriesOf(name, text) > MOST_LIST_ENTRIES;
  for (const [, property = "", value = ""] of withoutComments(text).matchAll(LIST_PROPERTY)) {
    if (entriesOf(property, value) > MOST_LIST_ENTRIES) return true;
  }
  return false;
}
