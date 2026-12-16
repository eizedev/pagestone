// The one place values become text: numbers, percentages, amounts, dates and times, for tables,
// KPIs and charts alike. A format is plain data, checked against fixed lists, and gives a function
// from a value to text. Every Intl formatter gets an explicit locale from a ResolvedLocale and an
// explicit time zone, so the machine's locale and time zone never show.
import { isPlainObject } from "../data/options.ts";
import type { WallTime } from "../data/table.ts";
import { LocaleError } from "./errors.ts";
import type { ResolvedLocale } from "./resolve.ts";
import { wallClockIn, zoneClock } from "./time-zone.ts";

/** How a number is shown. Without a format it is a plain number in the numbers locale. */
export interface NumberFormat {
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
export interface DateFormat {
  /** "date", "time" or "datetime". Without it a WallTime shows what it holds, an instant both. */
  readonly show?: "date" | "time" | "datetime";
  /** The length of the date: "short" (31/12/2026), "medium" (the default) or "long". */
  readonly style?: "short" | "medium" | "long";
  /** Whether a time shows its seconds; default false. */
  readonly seconds?: boolean;
}

const NUMBER_STYLES: readonly unknown[] = ["decimal", "percent", "currency"];
const SHOWS: readonly unknown[] = ["date", "time", "datetime"];
const DATE_STYLES: readonly unknown[] = ["short", "medium", "long"];
const MAX_DIGITS = 20;

function refuse(code: "format" | "currency", message: string): never {
  throw new LocaleError(code, message);
}

function formatObject(format: unknown): Record<string, unknown> {
  if (format === undefined) return {};
  return isPlainObject(format) ? format : refuse("format", "A format must be an object.");
}

function currencyOf(style: unknown, currency: unknown): string | undefined {
  if (style !== "currency") {
    if (currency !== undefined) refuse("format", "A currency code needs the style currency.");
    return undefined;
  }
  if (currency === undefined) {
    refuse("currency", "A currency format needs a currency code, such as EUR.");
  }
  const known =
    typeof currency === "string" &&
    /^[A-Z]{3}$/.test(currency) &&
    Intl.supportedValuesOf("currency").includes(currency);
  return known
    ? currency
    : refuse("currency", "The currency is not an ISO 4217 code, such as EUR.");
}

function digitsOf(digits: unknown): number {
  const whole = typeof digits === "number" && Number.isInteger(digits);
  return whole && digits >= 0 && digits <= MAX_DIGITS
    ? digits
    : refuse(
        "format",
        `The fraction digits must be a whole number from 0 to ${String(MAX_DIGITS)}.`,
      );
}

function numberOptions(format: unknown): Intl.NumberFormatOptions {
  const { style = "decimal", currency, digits, compact = false } = formatObject(format);
  if (!NUMBER_STYLES.includes(style)) {
    refuse("format", "The number style must be decimal, percent or currency.");
  }
  const code = currencyOf(style, currency);
  const fixed = digits === undefined ? undefined : digitsOf(digits);
  if (typeof compact !== "boolean") refuse("format", "compact must be true or false.");
  return {
    // "negative": a value that rounds to zero never shows as -0
    signDisplay: "negative",
    ...(style === "percent" ? { style: "unit", unit: "percent" } : {}),
    ...(code === undefined ? {} : { style: "currency", currency: code }),
    ...(fixed === undefined ? {} : { minimumFractionDigits: fixed, maximumFractionDigits: fixed }),
    ...(compact ? { notation: "compact" } : {}),
  };
}

/** A function that shows numbers in the numbers locale; a LocaleError for a format it cannot use. */
export function numberFormat(
  locale: ResolvedLocale,
  format?: NumberFormat,
): (value: number) => string {
  const intl = new Intl.NumberFormat(locale.numbers, numberOptions(format));
  return (value) => {
    if (!Number.isFinite(value)) throw new RangeError("Only a finite number can be shown.");
    return intl.format(value);
  };
}

type Show = "date" | "time" | "datetime";

function dateOptions(format: unknown): {
  show: Show | undefined;
  intl: Intl.DateTimeFormatOptions;
} {
  const { show, style = "medium", seconds = false } = formatObject(format);
  if (show !== undefined && !SHOWS.includes(show)) {
    refuse("format", "show must be date, time or datetime.");
  }
  if (!DATE_STYLES.includes(style))
    refuse("format", "The date style must be short, medium or long.");
  if (typeof seconds !== "boolean") refuse("format", "seconds must be true or false.");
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
  format?: DateFormat,
): (value: WallTime) => string {
  const { show, intl } = dateOptions(format);
  const formats = wallClockFormats(locale, intl);
  return (value) => formats[show ?? value.kind].format(value.ms);
}

/**
 * A function that shows an instant, such as the time a report was made, as the wall clock of the
 * resolved time zone in the dates locale.
 */
export function instantFormat(
  locale: ResolvedLocale,
  format?: DateFormat,
): (instant: Date) => string {
  const { show, intl } = dateOptions(format);
  const formats = wallClockFormats(locale, intl);
  const clock = zoneClock(locale.timeZone);
  return (instant) => {
    const ms = instant.getTime();
    if (Number.isNaN(ms)) throw new RangeError("Only a valid date can be shown.");
    return formats[show ?? "datetime"].format(wallClockIn(ms, clock));
  };
}
