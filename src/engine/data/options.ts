// The options of a read that come with the request: the declared column types, the decimal mark and
// the time zone. They are caller input like the data, so they are checked once, before any row.
// Limits are no option: the operator sets them (limits.ts).
import { dataError } from "./errors.ts";
import type { ColumnType } from "./table.ts";

/** What every reader takes besides the input. The request and its report schema provide it. */
export interface ReadOptions {
  /**
   * The declared type of each column, by name. Only declared columns are converted; a name the data
   * does not have is ignored here.
   */
  readonly types?: Readonly<Record<string, ColumnType>>;
  /** The decimal mark of numbers in text: "." (the default) or ",". */
  readonly decimal?: "." | ",";
  /** The IANA time zone a date with a time and an offset (or `Z`) is shown in; default "UTC". */
  readonly timeZone?: string;
}

/** The checked options, ready for the values of one read. */
export interface Reading {
  readonly decimal: "." | ",";
  /** Gives the wall clock of an instant in the time zone of the options. */
  readonly zone: Intl.DateTimeFormat;
  /** The declared type of a column, looked up as an own property only. */
  typeOf(column: string): ColumnType | undefined;
}

const COLUMN_TYPES: readonly unknown[] = [
  "text",
  "number",
  "date",
  "datetime",
] satisfies ColumnType[];

/** An object as JSON makes it: no array, no Date, Map or class instance. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function checkTypes(types: unknown): Readonly<Record<string, ColumnType>> {
  if (types === undefined) return {};
  if (!isPlainObject(types) || !Object.values(types).every((type) => COLUMN_TYPES.includes(type))) {
    throw dataError("option", "A declared column type is not text, number, date or datetime.");
  }
  return types as Readonly<Record<string, ColumnType>>;
}

function zoneFormat(timeZone: unknown): Intl.DateTimeFormat {
  if (timeZone !== undefined && typeof timeZone !== "string") {
    throw dataError("option", "The time zone must be text, such as Europe/Zurich.");
  }
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone ?? "UTC",
      hourCycle: "h23",
      // the era tells the years before 1 apart: 1 BC is the year 0
      era: "short",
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
}

/** Checks the options of a read and prepares them; anything a reader cannot use is an option error. */
export function readingOf(options: unknown): Reading {
  if (!isPlainObject(options)) throw dataError("option", "The options must be an object.");
  const decimal = options.decimal ?? ".";
  if (decimal !== "." && decimal !== ",") {
    throw dataError("option", 'The decimal mark must be "." or ",".');
  }
  const types = checkTypes(options.types);
  const zone = zoneFormat(options.timeZone);
  return {
    decimal,
    zone,
    typeOf: (column) => (Object.hasOwn(types, column) ? types[column] : undefined),
  };
}
