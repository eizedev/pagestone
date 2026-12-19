// The operator's locale defaults as settings: a tag for every aspect, a tag each for the language,
// the numbers and the dates, and the time zone, each a line of text `locale.<field>` without a
// default. A request's own locale comes first (concepts/locale.md#resolution-order). Each value is
// checked by the same rule as a request's (locale/resolve.ts); renderOptionsOf passes them to
// every render.
import { LocaleError } from "../locale/errors.ts";
import {
  checkLocaleField,
  LOCALE_FIELDS,
  LOCALE_LIMITS,
  type LocaleSettings,
} from "../locale/resolve.ts";
import { variableOf } from "./define.ts";
import type { LineSetting, SettingValue } from "./kinds.ts";

/** Where the settings have their reason: the order in which the aspects are resolved. */
const DOCS = "concepts/locale.md#resolution-order";

/** What a tag allows, as the reference page states it. */
const TAG = "a BCP 47 language tag without an extension, such as `de-CH`";

/** What the time zone allows, as the reference page states it. */
const ZONE = "an IANA time zone, such as `Europe/Zurich`, or an offset, such as `+01:00`";

/** The settings of the locale, in the order the locale page lists the fields. */
export const LOCALE_SETTINGS: readonly LineSetting[] = Object.freeze(
  LOCALE_FIELDS.map((field) => {
    const key = `locale.${field}`;
    const zone = field === "timeZone";
    return Object.freeze({
      kind: "line",
      key,
      variable: variableOf(key),
      default: null,
      unset: "none",
      allowed: zone ? ZONE : TAG,
      maxLength: zone ? LOCALE_LIMITS.timeZone : LOCALE_LIMITS.tag,
      off: false,
      docs: DOCS,
      check: (value: string) => {
        try {
          // a tag in the spelling of the locale data, as a request's is used
          return { value: checkLocaleField(field, value.trim(), "operator") };
        } catch (error) {
          if (error instanceof LocaleError) return { wrong: error.message };
          throw error;
        }
      },
    } satisfies LineSetting);
  }),
);

/** The operator's locale settings of the checked values: only the fields that were set. */
export function localeOf(values: Readonly<Record<string, SettingValue>>): LocaleSettings {
  return Object.freeze(
    Object.fromEntries(
      LOCALE_FIELDS.flatMap((field) => {
        const value = values[`locale.${field}`];
        return typeof value === "string" ? [[field, value]] : [];
      }),
    ),
  );
}
