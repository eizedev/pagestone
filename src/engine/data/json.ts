// The JSON reader. The data is an array of objects, one per row; each key is a column, in the order
// the keys first appear. A value is text, a number, true, false or null: a nested object or array is
// refused, since the data comes prepared. JSON says what is a number; text becomes a number or a
// date only where the schema declares the column.
import { countLineBreaks, decode } from "./decode.ts";
import { dataError, type DataErrorPlace } from "./errors.ts";
import { checkColumns, checkRows, limitsOf, type DataLimits } from "./limits.ts";
import { isPlainObject, readingOf, type ReadOptions, type Reading } from "./options.ts";
import type { Reader, ReaderFactory } from "./reader.ts";
import type { Cell, ColumnType, Table } from "./table.ts";
import { exactNumber, typedText } from "./values.ts";

const SHAPE = "The JSON data must be an array of objects, one per row.";

/** The column names in the order their keys first appear, checked against the column limit. */
function columnNames(rows: readonly unknown[], limits: DataLimits): string[] {
  const names = new Set<string>();
  rows.forEach((row, index) => {
    if (!isPlainObject(row)) throw dataError("shape", SHAPE, { row: index + 1 });
    for (const key of Object.keys(row)) {
      if (names.has(key)) continue;
      names.add(key);
      checkColumns(names.size, limits);
    }
  });
  return [...names];
}

/** One JSON value as a cell, typed where its column is declared. */
function cell(
  value: unknown,
  type: ColumnType | undefined,
  reading: Reading,
  place: DataErrorPlace,
): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
    throw dataError(
      "shape",
      "A value is an object or an array; a value is text, a number, true, false or null.",
      place,
    );
  }
  // JSON.parse has rounded the number already; what it cannot keep exact is refused here
  if (typeof value === "number") exactNumber(value, false, place);
  if (type === undefined || (type === "number" && typeof value === "number")) {
    return value === 0 ? 0 : value;
  }
  // a number or a boolean in a column of another type is read as its JSON text
  return typedText(String(value), type, reading, place);
}

/** The table of data that is already parsed, with the same checks and rules as JSON text. */
function fromValue(value: unknown, options: ReadOptions, limits: DataLimits): Table {
  const reading = readingOf(options);
  if (!Array.isArray(value)) throw dataError("shape", SHAPE);
  checkRows(value.length, 0, limits);
  // Array.from turns the holes of a sparse array into undefined, which is no row
  const rows: readonly unknown[] = Array.from(value as unknown[]);
  const columns = columnNames(rows, limits);
  checkRows(rows.length, columns.length, limits);
  const types = columns.map((name) => reading.typeOf(name));
  const table = rows.map((row, index) =>
    columns.map((name, column) => {
      const record = row as Record<string, unknown>;
      const place = { row: index + 1, column: column + 1 };
      return cell(Object.hasOwn(record, name) ? record[name] : null, types[column], reading, place);
    }),
  );
  return { columns, rows: table };
}

/**
 * The line of a JSON syntax error, from the position the parser names (it does not always name
 * one). Only that number is read: the parser's message quotes the text around the error.
 */
function syntaxPlace(error: unknown, text: string): DataErrorPlace {
  const match = error instanceof Error ? /\bposition (\d+)\b/.exec(error.message) : null;
  if (match === null) return {};
  return { line: countLineBreaks(text.slice(0, Number(match[1]))) + 1 };
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw dataError("syntax", "The data is not valid JSON.", syntaxPlace(error, text));
  }
}

/** The JSON reader: JSON text, or data already parsed such as the data inside a JSON request. */
export interface JsonReader extends Reader {
  /**
   * Reads data that is already parsed, with the same checks and rules as JSON text. The byte limit
   * does not apply: the request's own size limit covers it.
   */
  readValue(value: unknown, options?: ReadOptions): Table;
}

/** A JSON reader with the operator's limits. */
export const createJsonReader: ReaderFactory<JsonReader> = (given) => {
  const limits = limitsOf(given);
  return {
    format: "json",
    read: (input, options = {}) => {
      readingOf(options);
      return fromValue(parse(decode(input, limits)), options, limits);
    },
    readValue: (value, options = {}) => fromValue(value, options, limits),
  };
};

/** A JSON reader with the default limits. */
export const jsonReader = createJsonReader();
