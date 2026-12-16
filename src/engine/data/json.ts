// The JSON reader. The data is an array of objects, one per row; each key is a column, in the order
// the keys first appear. A value is text, a number, true, false or null: a nested object or array is
// refused, since the data comes prepared. JSON says what is a number; text becomes a number or a
// date only where the schema declares the column.
import { decode } from "./decode.ts";
import { dataError, type DataErrorPlace } from "./errors.ts";
import { checkColumns, checkRows, limitsOf, type DataLimits } from "./limits.ts";
import { readingOf, type ReadOptions, type Reading } from "./options.ts";
import type { Reader } from "./reader.ts";
import type { Cell, ColumnType, Table } from "./table.ts";
import { typedText } from "./values.ts";

const SHAPE = "The JSON data must be an array of objects, one per row.";

function isRow(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The column names in the order their keys first appear, checked against the column limit. */
function columnNames(rows: readonly unknown[], limits: DataLimits): string[] {
  const names = new Set<string>();
  rows.forEach((row, index) => {
    if (!isRow(row)) throw dataError("shape", SHAPE, { row: index + 1 });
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
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw dataError("value", "A number is too large.", place);
  }
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
    throw dataError(
      "shape",
      "A value is an object or an array; a value is text, a number, true, false or null.",
      place,
    );
  }
  if (type === undefined || (type === "number" && typeof value === "number")) {
    return value === 0 ? 0 : value;
  }
  // a number or a boolean in a column of another type is read as its JSON text
  return typedText(String(value), type, reading, place);
}

/**
 * Reads data that is already parsed, such as the data inside a JSON request: the same checks and
 * rules as reading JSON text, without the byte limit, which the request's own size limit covers.
 */
export function readJsonValue(
  value: unknown,
  options: ReadOptions = {},
  given?: Partial<DataLimits>,
): Table {
  const reading = readingOf(options);
  const limits = limitsOf(given);
  if (!Array.isArray(value)) throw dataError("shape", SHAPE);
  const rows: readonly unknown[] = value;
  checkRows(rows.length, 0, limits);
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
  const before = text.slice(0, Number(match[1]));
  return { line: (before.match(/\r\n|\r|\n/g) ?? []).length + 1 };
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw dataError("syntax", "The data is not valid JSON.", syntaxPlace(error, text));
  }
}

function read(
  input: Uint8Array | string,
  options: ReadOptions = {},
  given?: Partial<DataLimits>,
): Table {
  readingOf(options);
  return readJsonValue(parse(decode(input, limitsOf(given))), options, given);
}

export const jsonReader: Reader = { format: "json", read };
