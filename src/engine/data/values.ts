// Text to typed values, for the columns a request declares. Numbers and dates are read from one
// fixed form each, never in the machine's locale or time zone, and never with Date.parse.
import { wallClockIn, zoneClock, type ZoneClock } from "../locale/time-zone.ts";
import { dataError, type DataErrorPlace } from "./errors.ts";
import type { Reading } from "./options.ts";
import type { Cell, ColumnType, WallTime } from "./table.ts";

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
    "data-value",
    `The column is declared as ${type}; a value is not ${forms[type]}.`,
    place,
  );
}

/**
 * A number that a double keeps well enough to print, or a value error: beyond
 * Number.MAX_SAFE_INTEGER whole numbers lose digits (an ID of 20 digits would print wrong), and a
 * number that is not 0 must not read as 0.
 */
export function exactNumber(value: number, notZero: boolean, place: DataErrorPlace): number {
  if (
    !Number.isFinite(value) ||
    Math.abs(value) > Number.MAX_SAFE_INTEGER ||
    (value === 0 && notZero)
  ) {
    throw dataError(
      "data-value",
      "A number is too large or too small to keep exact; send it as text.",
      place,
    );
  }
  return value === 0 ? 0 : value;
}

function number(text: string, reading: Reading, place: DataErrorPlace): number {
  const decimal = reading.decimal;
  if (!NUMBER[decimal].test(text)) refuse("number", place);
  const value = Number(decimal === "," ? text.replace(",", ".") : text);
  const mantissa = text.split(/[eE]/)[0] ?? "";
  return exactNumber(value, /[1-9]/.test(mantissa), place);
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

function offsetMinutes(offset: string): number {
  if (offset === "Z") return 0;
  const sign = offset.startsWith("-") ? -1 : 1;
  return sign * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4, 6)));
}

/**
 * A date (2026-12-31) or a date with a time (2026-12-31T23:59, with optional seconds and an
 * optional offset or Z) as a wall clock, or undefined when the text is not one or names a day or
 * time that does not exist. A time with an offset becomes the wall clock of `zone`. The one reading
 * of dates, for data and for the dates a block holds.
 */
function parseWallTime(
  text: string,
  type: "date" | "datetime",
  zone: ZoneClock,
): WallTime | undefined {
  const match = (type === "date" ? DATE : DATETIME).exec(text);
  if (match === null) return undefined;
  const [, year, month, day, hour, minute, second, fraction, offset] = match;
  const parts = [year, month, day, hour, minute, second].map((part) => Number(part ?? 0));
  parts.push(Number((fraction ?? "").padEnd(3, "0").slice(0, 3)));
  const ms = wallMs(parts);
  if (ms === null) return undefined;
  if (offset === undefined) return { kind: type, ms };
  const instant = ms - offsetMinutes(offset) * MS_PER_MINUTE;
  return { kind: type, ms: wallClockIn(instant, zone) };
}

function dateTime(
  text: string,
  type: "date" | "datetime",
  reading: Reading,
  place: DataErrorPlace,
): WallTime {
  return parseWallTime(text, type, reading.zone) ?? refuse(type, place);
}

/** How the values of one column are read: its declared type, and whether a blank one is refused. */
export interface ColumnReading {
  readonly type: ColumnType | undefined;
  readonly required: boolean;
}

/** How each of `columns` is read, in their order. */
export const columnReadings = (columns: readonly string[], reading: Reading): ColumnReading[] =>
  columns.map((name) => ({ type: reading.typeOf(name), required: reading.isRequired(name) }));

/**
 * `cell`, unless it is blank and its column is declared as required. Blank is null, or text of
 * nothing but white space, as typedText reads it for the types other than text.
 */
export function presentCell(cell: Cell, required: boolean, place: DataErrorPlace): Cell {
  if (required && (cell === null || (typeof cell === "string" && cell.trim() === ""))) {
    throw dataError(
      "data-value-missing",
      "The column is declared as required; the value is blank.",
      place,
    );
  }
  return cell;
}

/** Text as a value of the given type; blank text is null for every type but text. */
export function typedText(
  text: string,
  type: ColumnType,
  reading: Reading,
  place: DataErrorPlace,
): Cell {
  if (type === "text") return text;
  const trimmed = text.trim();
  if (trimmed === "") return null;
  return type === "number"
    ? number(trimmed, reading, place)
    : dateTime(trimmed, type, reading, place);
}

/**
 * The date or the date and time a text holds, such as 2026-12-31 or 2026-12-31T14:30, as the wall
 * clock of `timeZone` shows it; undefined when it holds neither.
 */
export function parseDateOrTime(text: string, timeZone: string): WallTime | undefined {
  const zone = zoneClock(timeZone);
  return parseWallTime(text, "date", zone) ?? parseWallTime(text, "datetime", zone);
}
