// Text that reaches a terminal, a log or a PDF's metadata from outside the code: a display name, a
// path, an argument or an operator's setting. The command line and the branding settings both check it.

/** Control and formatting characters, which could move the cursor or hide text in a terminal. */
export const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
