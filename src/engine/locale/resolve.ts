// Locale per aspect. Language, numbers, dates and the time zone are resolved one by one, so a
// report can have English text with Swiss numbers. Each aspect takes the first of: the request's
// aspect, the request's tag, the operator's aspect, the operator's tag, the default. A tag names no
// time zone, so the time zone takes the request's, the operator's or UTC. The machine's locale and
// time zone are never asked.
import { isPlainObject } from "../util/plain-object.ts";
import { LocaleError } from "./errors.ts";
import { zoneClock } from "./time-zone.ts";

/**
 * The locale settings of a request or of the operator. Every field is optional. The request schema
 * has the same fields; the operator's come with the server settings (#30), and until then the code
 * that renders passes them to resolveLocale.
 */
export interface LocaleSettings {
  /** A BCP 47 language tag for every aspect, such as "de-CH". */
  readonly tag?: string;
  /** The tag of the text Pagestone writes itself, such as labels and the document's language. */
  readonly language?: string;
  /** The tag of numbers, percentages and amounts: decimal mark, grouping, currency symbol. */
  readonly numbers?: string;
  /** The tag of dates and times: their order, separators, month names and 12 or 24 hours. */
  readonly dates?: string;
  /** The IANA time zone instants are shown in, such as "Europe/Zurich". */
  readonly timeZone?: string;
}

/** The resolved aspects: a tag with locale data for each, and a known time zone. */
export interface ResolvedLocale {
  readonly language: string;
  readonly numbers: string;
  readonly dates: string;
  readonly timeZone: string;
}

/** What ends the chain when neither the request nor the operator sets an aspect. */
export const LOCALE_DEFAULTS: ResolvedLocale = Object.freeze({
  language: "en-US",
  numbers: "en-US",
  dates: "en-US",
  timeZone: "UTC",
});

/**
 * The longest setting, in characters, checked before Intl sees it. A tag gets the 35 characters
 * RFC 5646 (section 4.4.1) asks every implementation to support; Pagestone takes no extensions.
 * The longest canonical IANA time zone of the locale data has 30 characters, the longest alias it
 * accepts 32 (America/Argentina/ComodRivadavia), and an offset such as +01:00 has 6.
 */
export const LOCALE_LIMITS = Object.freeze({ tag: 35, timeZone: 64 });

type Source = "request" | "operator";
const TAG_FIELDS = ["tag", "language", "numbers", "dates"] as const;
/** The fields of LocaleSettings, in the order the docs list them. */
export const LOCALE_FIELDS = [...TAG_FIELDS, "timeZone"] as const;
const FIELDS: readonly string[] = LOCALE_FIELDS;
type Field = (typeof LOCALE_FIELDS)[number];

/** Settings with every value checked: tags as the locale they use, the time zone as given. */
type Checked = Partial<Record<Field, string>>;

/**
 * The locale a tag formats with, or a LocaleError. Intl falls back to the machine's locale for a
 * tag it has no data for ("xx", "und"), so such a tag is refused before any formatter sees it. A
 * region or variant without data of its own falls back to its language, as BCP 47 lookup does.
 */
function localeOf(tag: string, setting: string): string {
  const refuse = (why: string): never => {
    throw new LocaleError("locale", `The ${setting} ${why}`);
  };
  let canonical: string;
  try {
    canonical = Intl.getCanonicalLocales(tag)[0] ?? refuse("is empty.");
  } catch (error) {
    if (error instanceof LocaleError) throw error;
    return refuse("is not a BCP 47 language tag, such as de-CH.");
  }
  // a subtag of one character starts an extension or private use; canonicalising can add one
  // (en-US-POSIX becomes en-US-u-va-posix), so the canonical form is checked, not the input
  if (/(?:^|-)[0-9a-z](?:-|$)/i.test(canonical)) {
    refuse(
      "has an extension (-u-, -t- or -x-), in its canonical form at least; give the language, script and region only.",
    );
  }
  const supported =
    Intl.NumberFormat.supportedLocalesOf(canonical).length > 0 &&
    Intl.DateTimeFormat.supportedLocalesOf(canonical).length > 0;
  if (!supported) refuse("names a language Pagestone has no locale data for.");
  return new Intl.NumberFormat(canonical).resolvedOptions().locale;
}

/** The time zone in the spelling of the locale data, or a LocaleError. */
function zoneOf(zone: unknown, setting: string): string {
  try {
    if (typeof zone !== "string" || zone.length > LOCALE_LIMITS.timeZone) throw new TypeError();
    return zoneClock(zone).resolvedOptions().timeZone;
  } catch {
    throw new LocaleError(
      "time-zone",
      `The ${setting} is neither an IANA time zone, such as UTC, nor an offset such as +01:00.`,
    );
  }
}

/**
 * One field of the settings, checked: a tag as the locale it uses, the time zone in the spelling
 * of the locale data. Throws a LocaleError that names the setting, never its value.
 */
export function checkLocaleField(field: Field, value: unknown, source: Source): string {
  if (field === "timeZone") return zoneOf(value, `${source}'s time zone`);
  const setting = `${source}'s locale ${field}`;
  if (typeof value !== "string") throw new LocaleError("locale", `The ${setting} must be text.`);
  // in characters, as the schema counts; the first test spares the count for short tags
  if (value.length > LOCALE_LIMITS.tag && Array.from(value).length > LOCALE_LIMITS.tag) {
    const most = String(LOCALE_LIMITS.tag);
    throw new LocaleError("locale", `The ${setting} is longer than ${most} characters.`);
  }
  return localeOf(value, setting);
}

function checked(settings: unknown, source: Source): Checked {
  if (settings === undefined) return {};
  if (!isPlainObject(settings)) {
    throw new LocaleError("locale", `The ${source}'s locale settings must be an object.`);
  }
  if (!Object.keys(settings).every((field) => FIELDS.includes(field))) {
    throw new LocaleError(
      "locale",
      `The ${source}'s locale settings hold a field other than ${FIELDS.join(", ")}.`,
    );
  }
  const result: Checked = {};
  for (const field of LOCALE_FIELDS) {
    const value = settings[field];
    if (value !== undefined) result[field] = checkLocaleField(field, value, source);
  }
  return result;
}

/**
 * Resolves each aspect from the request's and the operator's settings. Every value given is
 * checked, also one a later step would not need: a wrong setting is an error, never skipped.
 */
export function resolveLocale(request?: LocaleSettings, operator?: LocaleSettings): ResolvedLocale {
  const asked = checked(request, "request");
  const set = checked(operator, "operator");
  const aspect = (name: "language" | "numbers" | "dates"): string =>
    asked[name] ?? asked.tag ?? set[name] ?? set.tag ?? LOCALE_DEFAULTS[name];
  return {
    language: aspect("language"),
    numbers: aspect("numbers"),
    dates: aspect("dates"),
    timeZone: asked.timeZone ?? set.timeZone ?? LOCALE_DEFAULTS.timeZone,
  };
}
