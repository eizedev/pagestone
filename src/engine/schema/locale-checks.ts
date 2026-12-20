// The check of a request's locale settings beyond its schema: each tag must have locale data and
// carry no extension, and the time zone must be known. The locale module owns the rule
// (locale/resolve.ts), so validation and resolveLocale refuse the same values. Validation reports
// every refused field at once, at its path; a message names the setting, never its value.
import { LocaleError, type LocaleErrorCode } from "../locale/errors.ts";
import { checkLocaleField, LOCALE_FIELDS } from "../locale/resolve.ts";
import type { SchemaError } from "./errors.ts";
import type { RenderRequest } from "./types.ts";

const HINTS: Readonly<Partial<Record<LocaleErrorCode, string>>> = {
  "locale-invalid":
    "Use a BCP 47 language tag without extensions that has locale data, such as de-CH.",
  "time-zone-invalid":
    "Use an IANA time zone, such as Europe/Zurich or UTC, or an offset such as +01:00.",
};

/** The errors of a request's locale settings, which passed the schema. */
export function localeErrors(request: RenderRequest): SchemaError[] {
  const settings = request.locale;
  if (settings === undefined) return [];
  return LOCALE_FIELDS.flatMap((field) => {
    const value = settings[field];
    if (value === undefined) return [];
    try {
      checkLocaleField(field, value, "request");
      return [];
    } catch (error) {
      if (!(error instanceof LocaleError)) throw error;
      const { code, message } = error;
      return [{ path: `/locale/${field}`, schemaPath: "", code, message, hint: HINTS[code] ?? "" }];
    }
  });
}
