// The errors of the locale settings and the formats. A message names the setting that was refused,
// never its value: the value is caller input, and messages reach logs and answers.

/** What was refused. Each code becomes a Problem Details type in the REST API later. */
export type LocaleErrorCode =
  /** A language tag that is not well formed, carries extensions, or has no locale data here. */
  | "locale-invalid"
  /** A time zone that is not a known IANA time zone. */
  | "time-zone-invalid"
  /** A currency format without a currency code, or a code that is not a known ISO 4217 currency. */
  | "currency-invalid"
  /** A format the formatters cannot use, such as an unknown style or too many fraction digits. */
  | "format-invalid";

/** An error of the locale settings or a format, with a code callers can react to. */
export class LocaleError extends Error {
  readonly code: LocaleErrorCode;

  constructor(code: LocaleErrorCode, message: string) {
    super(message);
    this.name = "LocaleError";
    this.code = code;
  }
}
