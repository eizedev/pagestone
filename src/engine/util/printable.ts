// Text that reaches a terminal, a log or a PDF's metadata from outside the code: a display name, a
// path, an argument or an operator's setting. The command line and the branding settings both check it.

/** Control and formatting characters, which could move the cursor or hide text in a terminal. */
export const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** The longest name a problem shows: a key, a variable, a template's folder or file. */
export const NAMED = 80;

/**
 * A name from a file, a folder or the environment as a problem shows it: without the characters
 * UNPRINTABLE matches, and cut after NAMED characters.
 */
export function printableName(name: string): string {
  const clean = name.replace(UNPRINTABLE, "");
  return clean.length > NAMED ? `${clean.slice(0, NAMED)}...` : clean;
}
