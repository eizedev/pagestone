/**
 * Lists in CSS that a drawing may hold only short: a dash array and a list of shadows are drawn
 * again wherever their element is drawn and inherited, which the drawing cost does not follow for
 * CSS. Drawings use a few entries.
 */

import { withoutComments } from "./style.ts";

/** The most entries of a dash array or of a list of shadows. */
const MOST_LIST_ENTRIES = 64;
/** A list property and its value up to the end of its declaration; not preceded by a name part. */
const LIST_PROPERTY = /(?<![\w-])(stroke-dasharray|text-shadow)\s*:([^;}]*)/gi;
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)/g;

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
  // a custom property or an attribute could hold any part of the list, and several be joined
  if (/\b(?:var|attr|env)\(/i.test(value)) return Infinity;
  return property.toLowerCase() === "text-shadow"
    ? shadowsOf(value)
    : (value.match(NUMBER)?.length ?? 0);
}

/**
 * Whether a style element's text, or the attribute `name`, holds a list longer than drawings use.
 * Of the attributes only a style and a dash array are read: the others are no CSS, and their text,
 * such as a label with an apostrophe, need not read as CSS.
 */
export function longList(text: string, name = "style"): boolean {
  if (name === "stroke-dasharray") return entriesOf(name, text) > MOST_LIST_ENTRIES;
  if (name !== "style") return false;
  // a value ends at ";" or "}" even in a string: Chromium drops such a list as invalid anyway
  for (const [, property = "", value = ""] of withoutComments(text).matchAll(LIST_PROPERTY)) {
    if (entriesOf(property, value) > MOST_LIST_ENTRIES) return true;
  }
  return false;
}
