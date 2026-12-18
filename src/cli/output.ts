// What the command line writes for a reader or a program: one line of JSON, or lines of text,
// each without the characters a terminal or a log would act on.
import { UNPRINTABLE } from "../engine/index.ts";

/** `value` as one line of JSON. */
export function jsonLine(value: object): string {
  // JSON escapes C0 controls itself; C1 controls and formatting characters are escaped here too
  const escaped = JSON.stringify(value).replace(
    UNPRINTABLE,
    // every UTF-16 unit, so a character outside the BMP stays a valid pair
    (c) =>
      [...Array(c.length).keys()]
        .map((i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, "0")}`)
        .join(""),
  );
  return `${escaped}\n`;
}

/** Lines as text, each without the characters a terminal would act on. */
export const textLines = (lines: readonly string[]) =>
  `${lines.map((line) => line.replace(UNPRINTABLE, "?")).join("\n")}\n`;
