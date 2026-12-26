// The options of a read that come with the request: the declared column types, the decimal mark and
// the time zone. They are caller input like the data, so they are checked once, before any row.
// Limits are no option: the operator sets them (limits.ts).
import { isPlainObject } from "../util/plain-object.ts";
import { zoneClock, type ZoneClock } from "../locale/time-zone.ts";
import { dataError } from "./errors.ts";
import { COLUMN_TYPES, type ColumnType } from "./table.ts";

/** What every reader takes besides the input. The request's data sets provide it (sets.ts). */
export interface ReadOptions {
  /**
   * The declared type of each column, by name. Only declared columns are converted; a name the data
   * does not have is ignored here.
   */
  readonly types?: Readonly<Record<string, ColumnType>>;
  /** The columns whose every value must be there: a blank one is refused (values.ts). */
  readonly required?: readonly string[];
  /** The decimal mark of numbers in text: "." (the default) or ",". */
  readonly decimal?: "." | ",";
  /**
   * The IANA time zone a date with a time and an offset (or `Z`) is shown in; default "UTC". A
   * request passes the time zone resolveLocale gives (locale/resolve.ts).
   */
  readonly timeZone?: string;
}

/** The checked options, ready for the values of one read. */
export interface Reading {
  readonly decimal: "." | ",";
  /** Gives the wall clock of an instant in the time zone of the options. */
  readonly zone: ZoneClock;
  /** The declared type of a column, looked up as an own property only. */
  typeOf(column: string): ColumnType | undefined;
  /** Whether a blank value of the column is refused. */
  isRequired(column: string): boolean;
}

const TYPES: readonly unknown[] = COLUMN_TYPES;

function checkTypes(types: unknown): Readonly<Record<string, ColumnType>> {
  if (types === undefined) return {};
  if (!isPlainObject(types) || !Object.values(types).every((type) => TYPES.includes(type))) {
    throw dataError("data-option", "A declared column type is not text, number, date or datetime.");
  }
  return types as Readonly<Record<string, ColumnType>>;
}

function checkRequired(required: unknown): ReadonlySet<string> {
  if (required === undefined) return new Set();
  if (!Array.isArray(required) || !required.every((column) => typeof column === "string")) {
    throw dataError("data-option", "The required columns are not a list of names.");
  }
  return new Set(required);
}

function zoneOf(timeZone: unknown): ZoneClock {
  if (timeZone !== undefined && typeof timeZone !== "string") {
    throw dataError("data-option", "The time zone must be text, such as Europe/Zurich.");
  }
  try {
    return zoneClock(timeZone ?? "UTC");
  } catch {
    throw dataError(
      "data-option",
      "The time zone is neither an IANA time zone, such as Europe/Zurich, nor an offset such as +01:00.",
    );
  }
}

/** Checks the options of a read and prepares them; anything a reader cannot use is an option error. */
export function readingOf(options: unknown): Reading {
  if (!isPlainObject(options)) throw dataError("data-option", "The options must be an object.");
  const decimal = options.decimal ?? ".";
  if (decimal !== "." && decimal !== ",") {
    throw dataError("data-option", 'The decimal mark must be "." or ",".');
  }
  const types = checkTypes(options.types);
  const required = checkRequired(options.required);
  const zone = zoneOf(options.timeZone);
  return {
    decimal,
    zone,
    typeOf: (column) => (Object.hasOwn(types, column) ? types[column] : undefined),
    isRequired: (column) => required.has(column),
  };
}
