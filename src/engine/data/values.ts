// Text to typed values, for the columns a report schema declares. Numbers and dates are read from one
// fixed form each, never in the machine's locale or time zone, and never with Date.parse.
import { dataError, type DataErrorPlace } from "./errors.ts";
import type { Cell, ColumnType, WallTime } from "./table.ts";

/** How a reader turns text into a typed value. */
export interface ValueOptions {
  /** The decimal mark of numbers in text: "." (the default) or ",". */
  readonly decimal?: "." | ",";
  /** The IANA time zone a date with a time and an offset (or `Z`) is shown in; default "UTC". */
  readonly timeZone?: string;
}

const NUMBER = {
  ".": /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/,
  ",": /^[+-]?(?:\d+(?:,\d*)?|,\d+)(?:[eE][+-]?\d+)?$/,
};
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/;
const MS_PER_MINUTE = 60_000;

function refuse(type: ColumnType, place: DataErrorPlace): never {
  const forms: Record<ColumnType, string> = {
    text: "text",
    number: "a number such as -1234.5 (no thousands separators)",
    date: "a date such as 2026-12-31",
    datetime: "a date and time such as 2026-12-31T23:59:00, with an optional offset",
  };
  throw dataError(
    "value",
    `The column is declared as ${type}; a value is not ${forms[type]}.`,
    place,
  );
}

function number(text: string, options: ValueOptions, place: DataErrorPlace): number {
  const decimal = options.decimal ?? ".";
  if (!NUMBER[decimal].test(text)) refuse("number", place);
  const value = Number(decimal === "," ? text.replace(",", ".") : text);
  if (!Number.isFinite(value)) refuse("number", place);
  return value === 0 ? 0 : value;
}

/** Milliseconds of a wall clock read as UTC, or null for a day or time that does not exist. */
function wallMs(parts: readonly number[]): number | null {
  const [year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0, ms = 0] = parts;
  if (hour > 23 || minute > 59 || second > 59) return null;
  const date = new Date(0);
  // setUTCFullYear, not Date.UTC: Date.UTC reads the years 0 to 99 as 1900 to 1999
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, ms);
  const real = date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? date.getTime() : null;
}

// one format per time zone; only zones Intl knows are kept, so the map stays small
const offsetFormats = new Map<string, Intl.DateTimeFormat>();

/** The format that gives the wall clock of an instant in a time zone; a bad zone is an option error. */
function zoneFormat(timeZone: string): Intl.DateTimeFormat {
  let format = offsetFormats.get(timeZone);
  if (format === undefined) {
    try {
      format = new Intl.DateTimeFormat("en-US", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
      });
    } catch {
      throw dataError(
        "option",
        "The time zone is not a known IANA time zone, such as Europe/Zurich.",
      );
    }
    offsetFormats.set(timeZone, format);
  }
  return format;
}

/** The wall clock in `timeZone` of the instant `utcMs`. */
function inZone(utcMs: number, timeZone: string): number {
  const fields: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  for (const part of zoneFormat(timeZone).formatToParts(utcMs))
    fields[part.type] = Number(part.value);
  const { year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0 } = fields;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, ((utcMs % 1000) + 1000) % 1000);
  return date.getTime();
}

function offsetMinutes(offset: string): number {
  if (offset === "Z") return 0;
  const sign = offset.startsWith("-") ? -1 : 1;
  return sign * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4, 6)));
}

function dateTime(
  text: string,
  type: "date" | "datetime",
  options: ValueOptions,
  place: DataErrorPlace,
): WallTime {
  const match = (type === "date" ? DATE : DATETIME).exec(text);
  if (match === null) refuse(type, place);
  const [, year, month, day, hour, minute, second, fraction, offset] = match;
  const parts = [year, month, day, hour, minute, second].map((part) => Number(part ?? 0));
  parts.push(Number((fraction ?? "").padEnd(3, "0").slice(0, 3)));
  const ms = wallMs(parts);
  if (ms === null) refuse(type, place);
  if (offset === undefined) return { kind: type, ms };
  const instant = ms - offsetMinutes(offset) * MS_PER_MINUTE;
  return { kind: type, ms: inZone(instant, options.timeZone ?? "UTC") };
}

/** Text as a value of the given type; blank text is null for every type but text. */
export function typedText(
  text: string,
  type: ColumnType,
  options: ValueOptions,
  place: DataErrorPlace,
): Cell {
  if (type === "text") return text;
  const trimmed = text.trim();
  if (trimmed === "") return null;
  return type === "number"
    ? number(trimmed, options, place)
    : dateTime(trimmed, type, options, place);
}

/** Checks the options of values once, before any row: an unknown time zone or decimal mark fails at once. */
export function checkValueOptions(options: ValueOptions): void {
  if (options.decimal !== undefined && !Object.hasOwn(NUMBER, options.decimal)) {
    throw dataError("option", 'The decimal mark must be "." or ",".');
  }
  if (options.timeZone !== undefined) zoneFormat(options.timeZone);
}
