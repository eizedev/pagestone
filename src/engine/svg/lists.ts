/**
 * CSS lists the drawing cost cannot follow: a dash array with a function, whose entries could come
 * from anywhere, and a text shadow, which is drawn wherever it is inherited. A text shadow is
 * refused, since a filter does what it does and the cost weighs it. The cost weighs a dash array
 * of plain numbers, however long (dashes.ts).
 */

import { withoutComments } from "./style.ts";
/**
 * A list property, with any vendor prefix, and its value up to the end of its declaration; not
 * preceded by another part of a name.
 */
const LIST_PROPERTY = /(?<![\w-])(?:-[a-z]+-)?(stroke-dasharray|text-shadow)\s*:([^;}]*)/gi;
/** A text shadow that draws nothing. */
const NO_SHADOW = /^\s*(?:none|initial)\s*(?:!\s*important\s*)?$/i;

const DASH_FUNCTION = "a function in a dash array";

/**
 * Whether a dash array holds a function: one could be an entry without a digit, such as calc(pi),
 * and var() or attr() could take any part of the list from elsewhere. Drawings write plain numbers.
 */
const dashFunction = (value: string) => /[\w-]\s*\(/.test(value);

/**
 * Why a style element's text, or the attribute `name`, holds a list the cost cannot follow, or
 * undefined. Of the attributes only a style and a dash array are read: the others are no CSS, and
 * their text, such as a label with an apostrophe, need not read as CSS.
 */
export function listRefusal(text: string, name = "style"): string | undefined {
  if (name === "stroke-dasharray") return dashFunction(text) ? DASH_FUNCTION : undefined;
  if (name !== "style") return undefined;
  // a value ends at ";" or "}" even in a string: Chromium drops such a list as invalid anyway
  for (const [, property = "", value = ""] of withoutComments(text).matchAll(LIST_PROPERTY)) {
    if (property.toLowerCase() === "text-shadow") {
      if (!NO_SHADOW.test(value)) return "a text shadow: a filter does the same, and is weighed";
    } else if (dashFunction(value)) {
      return DASH_FUNCTION;
    }
  }
  return undefined;
}
