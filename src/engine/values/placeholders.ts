// The placeholders of a report's named values, such as `{{customer}}`: how one is written, and how a
// text is read for them. One pass from left to right: a value is data, so what it holds is never
// read again, also when it looks like a placeholder. Anything else in braces is text.

/** A value's name: letters, digits, `_` and `-`, starting with a letter or a digit. */
const NAME = "[A-Za-z0-9][A-Za-z0-9_-]*";

/** A text that is one placeholder and nothing else, as a source for a schema's pattern. */
export const WHOLE_PLACEHOLDER = `^\\{\\{ *${NAME} *\\}\\}$`;

const PLACEHOLDER = new RegExp(`\\{\\{ *(${NAME}) *\\}\\}`, "g");
const AT = new RegExp(PLACEHOLDER.source, "y");
const WHOLE = new RegExp(`^\\{\\{ *(${NAME}) *\\}\\}$`);

/** The name in a text that is one placeholder and nothing else, else undefined. */
export const placeholderName = (text: unknown): string | undefined =>
  typeof text === "string" ? WHOLE.exec(text)?.[1] : undefined;

/** The placeholder that starts at `position` of `text`, as it is written, else an empty text. */
export function placeholderAt(text: string, position: number): string {
  AT.lastIndex = position;
  return AT.exec(text)?.[0] ?? "";
}

/** The names of the placeholders in `text`, each once, in their order. */
export const placeholderNames = (text: string): string[] => [
  ...new Set(Array.from(text.matchAll(PLACEHOLDER), ([, name = ""]) => name)),
];

/**
 * `text` with each placeholder replaced by what `valueOf` gives for its name; undefined leaves the
 * placeholder as it stands. It stops once the text is over `most` UTF-16 units, so many placeholders
 * of a long value cannot fill the memory: what it gives then is over the limit too.
 */
export function replacePlaceholders(
  text: string,
  valueOf: (name: string) => string | undefined,
  most: number,
): string {
  let filled = "";
  let from = 0;
  for (const match of text.matchAll(PLACEHOLDER)) {
    filled += text.slice(from, match.index) + (valueOf(match[1] ?? "") ?? match[0]);
    from = match.index + match[0].length;
    if (filled.length > most) return filled;
  }
  return filled + text.slice(from);
}
