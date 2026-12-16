// The CSV reader. RFC 4180 fields (csv-scan.ts) with a delimiter the caller names, a header row by
// default, and every row as wide as the first. Values stay text unless the schema declares their
// column's type.
import { csvRows, type CsvRow } from "./csv-scan.ts";
import { decode } from "./decode.ts";
import { dataError } from "./errors.ts";
import { checkRows, limitsOf } from "./limits.ts";
import type { ReadOptions, Reader } from "./reader.ts";
import { declaredType, type Cell, type ColumnType, type Table } from "./table.ts";
import { checkValueOptions, typedText } from "./values.ts";

/** The delimiters a caller can choose; a comma is the default, as in RFC 4180. */
export type CsvDelimiter = "," | ";" | "\t" | "|";
const DELIMITERS: readonly string[] = [",", ";", "\t", "|"];

export interface CsvOptions extends ReadOptions {
  /** The character between values; default ",". It is never guessed from the data. */
  readonly delimiter?: CsvDelimiter;
  /** Whether the first row names the columns; default true. Without one they are column1, column2, ... */
  readonly header?: boolean;
}

/** The column names from the header row: none may be empty, none may repeat. */
function headerNames(first: CsvRow): string[] {
  const seen = new Map<string, number>();
  first.fields.forEach((name, index) => {
    const column = index + 1;
    if (name.trim() === "") {
      throw dataError("header", "A column in the header row has no name.", {
        line: first.line,
        column,
      });
    }
    const earlier = seen.get(name);
    if (earlier !== undefined) {
      throw dataError("header", `The column has the same name as column ${String(earlier)}.`, {
        line: first.line,
        column,
      });
    }
    seen.set(name, column);
  });
  return first.fields;
}

function generatedNames(width: number): string[] {
  return Array.from({ length: width }, (_, index) => `column${String(index + 1)}`);
}

/** The values of a row, typed where the column is declared. */
function rowCells(
  fields: readonly string[],
  types: readonly (ColumnType | undefined)[],
  options: CsvOptions,
  place: { row: number; line: number },
): Cell[] {
  return fields.map((field, index) => {
    const type = types[index];
    return type === undefined
      ? field
      : typedText(field, type, options, { ...place, column: index + 1 });
  });
}

/** The rows again with the first one in front, without reading ahead. */
function* withFirst(first: CsvRow, rest: Iterable<CsvRow>): Generator<CsvRow> {
  yield first;
  yield* rest;
}

function read(input: Uint8Array | string, options: CsvOptions = {}): Table {
  const delimiter = options.delimiter ?? ",";
  if (!DELIMITERS.includes(delimiter)) {
    throw dataError("option", 'The delimiter must be ",", ";", a tab or "|".');
  }
  checkValueOptions(options);
  const limits = limitsOf(options.limits);
  const lines = csvRows(decode(input, limits), delimiter, limits);
  const first = lines.next();
  if (first.done === true) return { columns: [], rows: [] };
  const header = options.header ?? true;
  const columns = header ? headerNames(first.value) : generatedNames(first.value.fields.length);
  const types = columns.map((name) => declaredType(options.types, name));
  const rows: Cell[][] = [];
  for (const line of header ? lines : withFirst(first.value, lines)) {
    const place = { row: rows.length + 1, line: line.line };
    checkRows(place.row, columns.length, limits);
    if (line.fields.length !== columns.length) {
      throw dataError(
        "shape",
        `The row has ${String(line.fields.length)} values; the first row has ${String(columns.length)}.`,
        place,
      );
    }
    rows.push(rowCells(line.fields, types, options, place));
  }
  return { columns, rows };
}

export const csvReader: Reader<CsvOptions> = { format: "csv", read };
