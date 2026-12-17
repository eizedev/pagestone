/**
 * CSS lists the drawing cost cannot follow: a dash array and a text shadow are drawn again
 * wherever their element is drawn, and a shadow wherever it is inherited. A dash array may hold
 * as many entries as drawings use; a text shadow is refused, since a filter does what it does
 * and the cost weighs it.
 */

import { withoutComments } from "./style.ts";

/** The most entries of a dash array. */
const MOST_DASHES = 64;
/**
 * A list property, with any vendor prefix, and its value up to the end of its declaration; not
 * preceded by another part of a name.
 */
const LIST_PROPERTY = /(?<![\w-])(?:-[a-z]+-)?(stroke-dasharray|text-shadow)\s*:([^;}]*)/gi;
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;
/** A text shadow that draws nothing. */
const NO_SHADOW = /^\s*(?:none|initial)\s*(?:!\s*important\s*)?$/i;

const LONG_DASHES = "a dash array longer than drawings use";

/** Whether a dash array holds more entries than drawings use, or entries that are not numbers. */
function longDashes(value: string): boolean {
  // a function could be an entry without a digit, such as calc(pi), and var() or attr() could
  // take any part of the list from elsewhere: drawings write plain numbers
  if (/[\w-]\s*\(/.test(value)) return true;
  return (value.match(NUMBER)?.length ?? 0) > MOST_DASHES;
}

/**
 * Why a style element's text, or the attribute `name`, holds a list the cost cannot follow, or
 * undefined. Of the attributes only a style and a dash array are read: the others are no CSS, and
 * their text, such as a label with an apostrophe, need not read as CSS.
 */
export function listRefusal(text: string, name = "style"): string | undefined {
  if (name === "stroke-dasharray") return longDashes(text) ? LONG_DASHES : undefined;
  if (name !== "style") return undefined;
  // a value ends at ";" or "}" even in a string: Chromium drops such a list as invalid anyway
  for (const [, property = "", value = ""] of withoutComments(text).matchAll(LIST_PROPERTY)) {
    if (property.toLowerCase() === "text-shadow") {
      if (!NO_SHADOW.test(value)) return "a text shadow: a filter does the same, and is weighed";
    } else if (longDashes(value)) {
      return LONG_DASHES;
    }
  }
  return undefined;
}
