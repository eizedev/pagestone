// The JSON reader. The data is an array of objects, one per row; each key is a column. A value is
// text, a number, true, false or null: a nested object or array is refused, since the data comes
// prepared. JSON says what is a number; text becomes a number or a date only where the request
// declares the column.
import { decode } from "./decode.ts";
import { NESTED, precheckJson, SHAPE } from "./json-scan.ts";
import { countLineBreaks } from "./lines.ts";
import { inColumns } from "../problem-names.ts";
import { dataError, type DataErrorPlace } from "./errors.ts";
import { checkColumns, checkRows, limitsOf, type DataLimits } from "./limits.ts";
import { isPlainObject } from "../util/plain-object.ts";
import { readingOf, type ReadOptions, type Reading } from "./options.ts";
import type { Reader, ReaderFactory } from "./reader.ts";
import type { Cell, ColumnType, Table } from "./table.ts";
import { columnReadings, exactNumber, presentCell, typedText } from "./values.ts";

/**
 * The column names in the order their keys first appear, checked against the column limit. Object.keys
 * gives plain whole numbers (2024, not 02024) first, ascending: JSON.parse keeps no other order of them.
 */
function columnNames(rows: readonly unknown[], limits: DataLimits): string[] {
  const names = new Set<string>();
  rows.forEach((row, index) => {
    if (!isPlainObject(row)) throw dataError("data-shape", SHAPE, { row: index + 1 });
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
    throw dataError("data-shape", NESTED, place);
  }
  // JSON.parse has rounded the number already: a whole number it cannot keep exact is refused here,
  // a literal too small for a double (1e-999) has become 0 and cannot be told apart
  if (typeof value === "number") exactNumber(value, false, place);
  if (type === undefined || (type === "number" && typeof value === "number")) {
    return value === 0 ? 0 : value;
  }
  // a number or a boolean in a column of another type is read as its JSON text
  return typedText(String(value), type, reading, place);
}

/** The table of data that is already parsed, with the same checks and rules as JSON text. */
function fromValue(value: unknown, reading: Reading, limits: DataLimits): Table {
  if (!Array.isArray(value)) throw dataError("data-shape", SHAPE);
  checkRows(value.length, 0, limits);
  // Array.from turns the holes of a sparse array into undefined, which is no row
  const rows: readonly unknown[] = Array.from(value as unknown[]);
  const columns = columnNames(rows, limits);
  checkRows(rows.length, columns.length, limits);
  const readings = columnReadings(columns, reading);
  const table = inColumns(columns, () =>
    rows.map((row, index) =>
      columns.map((name, column) => {
        const record = row as Record<string, unknown>;
        const place = { row: index + 1, column: column + 1 };
        const value = Object.hasOwn(record, name) ? record[name] : null;
        const { type, required = false } = readings[column] ?? {};
        return presentCell(cell(value, type, reading, place), required, place);
      }),
    ),
  );
  return { columns, rows: table };
}

/**
 * The line of a JSON syntax error, from the position the parser names (it does not always name
 * one). Only that number is read: the parser's message quotes the text around the error.
 */
function syntaxPlace(error: unknown, text: string): DataErrorPlace {
  // anchored to the parser's own wording, so a "position" inside the quoted data is never read
  const match = error instanceof Error ? / in JSON at position (\d+)/.exec(error.message) : null;
  if (match === null) return {};
  return { line: countLineBreaks(text, 0, Math.min(Number(match[1]), text.length)) + 1 };
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw dataError("data-syntax", "The data is not valid JSON.", syntaxPlace(error, text));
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
      const reading = readingOf(options);
      const text = decode(input, limits);
      precheckJson(text, limits);
      return fromValue(parse(text), reading, limits);
    },
    readValue: (value, options = {}) => fromValue(value, readingOf(options), limits),
  };
};

/** A JSON reader with the default limits. */
export const jsonReader = createJsonReader();
