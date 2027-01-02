// The one place values become text: numbers, percentages, amounts, dates and times, for tables,
// KPIs and charts alike. A format is plain data, checked against fixed lists, and gives a function
// from a value to text. Every Intl formatter gets an explicit locale from a ResolvedLocale and an
// explicit time zone, so the machine's locale and time zone never show. A format error is a
// LocaleError when the function is made; a value that cannot be shown (NaN, an invalid date) is a
// RangeError when it is formatted. How an empty cell (null) shows is the caller's choice: it never
// reaches these functions.
import { isPlainObject } from "../util/plain-object.ts";
import type { WallTime } from "../data/table.ts";
import { decimalText, type Decimal } from "../decimal/decimal.ts";
import { LocaleError } from "./errors.ts";
import type { ResolvedLocale } from "./resolve.ts";
import { wallClockIn, zoneClock } from "./time-zone.ts";

/** How a number is shown. Without a format it is a plain number in the numbers locale. */
export interface NumberFormatSpec {
  /**
   * "decimal" (the default); "percent" for a value in percent, so 99.95 shows as 99.95 %; or
   * "currency" for an amount in `currency`.
   */
  readonly style?: "decimal" | "percent" | "currency";
  /** The ISO 4217 code of a currency amount, such as "EUR". Needed for "currency", never guessed. */
  readonly currency?: string;
  /** Exactly this many fraction digits, 0 to 20. Without it: up to 3, or the currency's own digits. */
  readonly digits?: number;
  /** Short forms such as 1.2K or 1,2 Mio., for chart axes and KPIs. */
  readonly compact?: boolean;
}

/** How a date or a time is shown. */
export interface DateFormatSpec {
  /** "date", "time" or "datetime". Without it a WallTime shows what it holds, an instant both. */
  readonly show?: "date" | "time" | "datetime";
  /** The length of the date: "short" (31/12/2026 in en-GB), "medium" (the default) or "long". */
  readonly style?: "short" | "medium" | "long";
  /** Whether a time shows its seconds; default false. */
  readonly seconds?: boolean;
}

const NUMBER_STYLES: readonly unknown[] = ["decimal", "percent", "currency"];
const SHOWS: readonly unknown[] = ["date", "time", "datetime"];
const DATE_STYLES: readonly unknown[] = ["short", "medium", "long"];
/** The most fraction digits a number format shows. */
export const MAX_DIGITS = 20;
// the ISO 4217 codes the ICU data of this Node.js knows; Intl would print any other three letters
const CURRENCIES: ReadonlySet<string> = new Set(Intl.supportedValuesOf("currency"));

/** A value a formatter can show, or a RangeError: a programmer error, since readers never give one. */
function finite(value: number): number {
  if (!Number.isFinite(value))
    throw new RangeError("Only a finite number or a valid date can be shown.");
  return value;
}

function refuse(code: "format-invalid" | "currency-invalid", message: string): never {
  throw new LocaleError(code, message);
}

function formatObject(format: unknown, fields: readonly string[]): Record<string, unknown> {
  if (format === undefined) return {};
  if (!isPlainObject(format)) refuse("format-invalid", "A format must be an object.");
  if (!Object.keys(format).every((field) => fields.includes(field))) {
    refuse("format-invalid", `A format holds a field other than ${fields.join(", ")}.`);
  }
  return format;
}

function currencyOf(style: unknown, currency: unknown): string | undefined {
  if (style !== "currency") {
    if (currency !== undefined)
      refuse("format-invalid", "A currency code needs the style currency.");
    return undefined;
  }
  if (currency === undefined) {
    refuse("currency-invalid", "A currency format needs a currency code, such as EUR.");
  }
  return typeof currency === "string" && CURRENCIES.has(currency)
    ? currency
    : refuse(
        "currency-invalid",
        "The currency is not a known ISO 4217 code in capitals, such as EUR.",
      );
}

/**
 * The fraction digits a currency shows by its own rule, such as 2 for EUR and 0 for JPY; a
 * LocaleError for a code that is no known currency. An amount rounded to them shows as it is.
 */
export function currencyDigits(currency: string): number {
  const code = currencyOf("currency", currency) ?? currency;
  // the digits are the currency's (ISO 4217 in ICU's data), the same in every locale
  const intl = new Intl.NumberFormat("en-US", { style: "currency", currency: code });
  return intl.resolvedOptions().maximumFractionDigits ?? 2;
}

function digitsOf(digits: unknown): number {
  const whole = typeof digits === "number" && Number.isInteger(digits);
  return whole && digits >= 0 && digits <= MAX_DIGITS
    ? digits
    : refuse(
        "format-invalid",
        `The fraction digits must be a whole number from 0 to ${String(MAX_DIGITS)}.`,
      );
}

function numberOptions(format: unknown): Intl.NumberFormatOptions {
  const {
    style = "decimal",
    currency,
    digits,
    compact = false,
  } = formatObject(format, ["style", "currency", "digits", "compact"]);
  if (!NUMBER_STYLES.includes(style)) {
    refuse("format-invalid", "The number style must be decimal, percent or currency.");
  }
  const code = currencyOf(style, currency);
  const fixed = digits === undefined ? undefined : digitsOf(digits);
  if (typeof compact !== "boolean") refuse("format-invalid", "compact must be true or false.");
  return {
    // "negative": a value that rounds to zero never shows as -0
    signDisplay: "negative",
    // the unit, not Intl's percent style: the value is already in percent, and the style would
    // multiply it by 100
    ...(style === "percent" ? { style: "unit", unit: "percent" } : {}),
    ...(code === undefined ? {} : { style: "currency", currency: code }),
    ...(fixed === undefined ? {} : { minimumFractionDigits: fixed, maximumFractionDigits: fixed }),
    ...(compact ? { notation: "compact" } : {}),
  };
}

/** How a number function writes its sign, beside the format. */
export interface NumberFormatOptions {
  /**
   * Always write the sign, as a deviation shows it: a plus before a positive number, and a minus
   * also before a negative one that rounds to zero, such as -0.004 with two digits. The minus is the
   * minus sign (U+2212), as wide as the plus: a hyphen is easy to miss in small type. Every other
   * number keeps the locale's own, which a spreadsheet reads as a number.
   */
  readonly signed?: boolean;
  /**
   * Show exactly this many fraction digits, or the more the format always shows, such as a
   * currency's two: a chart's value axis needs them for steps such as 0.0005 (#282), and shows each
   * of its labels with the same digits, 99.90 % beside 100.00 % (#291). A format with compact
   * notation keeps its own.
   */
  readonly fractionDigits?: number;
}

/** Intl's options for `format`, with `fractionDigits` as NumberFormatOptions describes it. */
function withDigits(
  locale: ResolvedLocale,
  intl: Intl.NumberFormatOptions,
  digits: number | undefined,
): Intl.NumberFormatOptions {
  if (digits === undefined || intl.notation === "compact") return intl;
  const shown = new Intl.NumberFormat(locale.numbers, intl).resolvedOptions();
  const exact = Math.min(Math.max(digits, shown.minimumFractionDigits ?? 0), MAX_DIGITS);
  return { ...intl, minimumFractionDigits: exact, maximumFractionDigits: exact };
}

/**
 * A function that shows numbers in the numbers locale; a LocaleError for a format it cannot use.
 * It shows a number or an exact Decimal; a Decimal is never turned into a double on the way. The
 * function throws a RangeError for NaN or an infinite number, such as a ratio 0/0: the block
 * that shows a computed value checks it with Number.isFinite first and decides what to show.
 */
export function numberFormat(
  locale: ResolvedLocale,
  format?: NumberFormatSpec,
  options: NumberFormatOptions = {},
): (value: number | Decimal) => string {
  const intl = new Intl.NumberFormat(locale.numbers, {
    ...withDigits(locale, numberOptions(format), options.fractionDigits),
    ...(options.signed === true ? { signDisplay: "always" } : {}),
  });
  // Intl reads a decimal's text exactly and rounds it half away from zero, as it does a number
  const exact = (value: number | Decimal) =>
    typeof value === "number" ? finite(value) : (decimalText(value) as Intl.StringNumericLiteral);
  if (options.signed !== true) return (value) => intl.format(exact(value));
  return (value) =>
    intl
      .formatToParts(exact(value))
      .map((part) => (part.type === "minusSign" ? part.value.replace("-", "\u2212") : part.value))
      .join("");
}

type Show = "date" | "time" | "datetime";

function dateOptions(format: unknown): {
  show: Show | undefined;
  intl: Intl.DateTimeFormatOptions;
} {
  const {
    show,
    style = "medium",
    seconds = false,
  } = formatObject(format, ["show", "style", "seconds"]);
  if (show !== undefined && !SHOWS.includes(show)) {
    refuse("format-invalid", "show must be date, time or datetime.");
  }
  if (!DATE_STYLES.includes(style))
    refuse("format-invalid", "The date style must be short, medium or long.");
  if (typeof seconds !== "boolean") refuse("format-invalid", "seconds must be true or false.");
  return {
    show: show as Show | undefined,
    intl: {
      dateStyle: style as "short" | "medium" | "long",
      // never "long": it would name a zone, and a wall clock has none
      timeStyle: seconds ? "medium" : "short",
    },
  };
}

/** Formats wall-clock milliseconds as a clock shows them: in UTC, which adds nothing. */
function wallClockFormats(locale: ResolvedLocale, intl: Intl.DateTimeFormatOptions) {
  const make = (options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat =>
    new Intl.DateTimeFormat(locale.dates, { ...options, timeZone: "UTC" });
  return {
    date: make({ dateStyle: intl.dateStyle }),
    time: make({ timeStyle: intl.timeStyle }),
    datetime: make(intl),
  } satisfies Record<Show, Intl.DateTimeFormat>;
}

/**
 * A function that shows a date or a date with a time from the data (a WallTime) in the dates
 * locale. The time zone does not apply: the reader already turned an instant into the wall clock
 * of the request's time zone.
 */
export function wallTimeFormat(
  locale: ResolvedLocale,
  format?: DateFormatSpec,
): (value: WallTime) => string {
  const { show, intl } = dateOptions(format);
  const formats = wallClockFormats(locale, intl);
  return (value) => {
    const shown = show ?? value.kind;
    if (!SHOWS.includes(shown)) throw new RangeError("A WallTime is either a date or a datetime.");
    return formats[shown].format(finite(value.ms));
  };
}

/**
 * A function that shows an instant, such as the time a report was made, as the wall clock of the
 * resolved time zone in the dates locale.
 */
export function instantFormat(
  locale: ResolvedLocale,
  format?: DateFormatSpec,
): (instant: Date) => string {
  const { show, intl } = dateOptions(format);
  const formats = wallClockFormats(locale, intl);
  const clock = zoneClock(locale.timeZone);
  return (instant) =>
    formats[show ?? "datetime"].format(wallClockIn(finite(instant.getTime()), clock));
}
