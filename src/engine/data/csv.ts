// The CSV reader. RFC 4180 fields (csv-scan.ts) with a delimiter the caller names, a header row by
// default, and every row as wide as the first. Values stay text unless the request declares their
// column's type. The delimiter is never guessed: data that reads as one column of whole lines, its
// first row holding another delimiter, prints with a warning, and a later row of another width
// fails with a hint at the delimiter.
import { csvRows, type CsvRow } from "./csv-scan.ts";
import { decode } from "./decode.ts";
import { inColumns } from "../problem-names.ts";
import { dataError } from "./errors.ts";
import { checkRows, limitsOf, type DataLimits } from "./limits.ts";
import { readingOf, type ReadOptions, type Reading } from "./options.ts";
import type { Reader, ReaderFactory } from "./reader.ts";
import type { Cell, ColumnType, Table } from "./table.ts";
import { typedText } from "./values.ts";
import { warning, type RenderWarning } from "../warnings.ts";

/** The delimiters a caller can choose; a comma is the default, as in RFC 4180. */
export const CSV_DELIMITERS = [",", ";", "\t", "|"] as const;
export type CsvDelimiter = (typeof CSV_DELIMITERS)[number];
const DELIMITERS: readonly string[] = CSV_DELIMITERS;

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

/** A delimiter as a message names it: in quotes, or "a tab". */
const delimiterName = (delimiter: string) => (delimiter === "\t" ? "a tab" : `"${delimiter}"`);

/** The value of a row of one text value, or undefined for any other row. */
const onlyValue = (row: readonly unknown[] | undefined) =>
  row?.length === 1 && typeof row[0] === "string" ? row[0] : undefined;

/** How many values `text` holds split at `delimiter`. */
const widthAt = (text: string, delimiter: string) => text.split(delimiter).length;

/**
 * Another delimiter that splits the one value of the first row into several, such as ";" in a row
 * read with ",": the sign of data written with another delimiter than the one it was read with.
 * With `next`, the row after it, that row must split into as many values, so a column whose name
 * happens to hold one, such as "Notes | remarks", is not taken for it. Undefined for a first row
 * of more than one value: a header such as "Sales, EUR;Target" is read as two and not checked.
 */
function otherDelimiter(
  first: readonly unknown[],
  delimiter: string,
  next?: readonly unknown[],
): string | undefined {
  const value = onlyValue(first);
  if (value === undefined) return undefined;
  const following = onlyValue(next);
  return DELIMITERS.find((other) => {
    const width = widthAt(value, other);
    if (other === delimiter || width < 2) return false;
    if (next === undefined) return true;
    return following !== undefined && widthAt(following, other) === width;
  });
}

/** What a first row of one value that `other` splits says about the delimiter, or "" for none. */
const delimiterHint = (other: string | undefined) =>
  other === undefined
    ? ""
    : ` The first row is one value that holds ${delimiterName(other)}: is that the data's delimiter?`;

/**
 * The warning csv-delimiter for a table read from CSV as one column whose first two rows another
 * delimiter splits alike: it prints as one column of whole lines. Undefined for any other table,
 * and for one without a row after the first. `path` is the data set's place in the request.
 */
export function delimiterWarning(
  table: Table,
  options: CsvOptions,
  path: string,
): RenderWarning | undefined {
  const { delimiter, header } = csvSettings(options);
  const rows = header ? [table.columns, ...table.rows.slice(0, 1)] : table.rows.slice(0, 2);
  const [first, next] = rows;
  if (rows.length < 2 || first === undefined) return undefined;
  const other = otherDelimiter(first, delimiter, next);
  if (other === undefined) return undefined;
  const message = `The CSV is read with ${delimiterName(delimiter)} as one column, and another delimiter, ${delimiterName(other)}, splits its rows alike.`;
  return warning("csv-delimiter", message, path);
}

function generatedNames(width: number): string[] {
  return Array.from({ length: width }, (_, index) => `column${String(index + 1)}`);
}

/** The values of a row, typed where the column is declared. */
function rowCells(
  fields: readonly string[],
  types: readonly (ColumnType | undefined)[],
  reading: Reading,
  place: { row: number; line: number },
): Cell[] {
  return fields.map((field, index) => {
    const type = types[index];
    return type === undefined
      ? field
      : typedText(field, type, reading, { ...place, column: index + 1 });
  });
}

/** The rows again with the first one in front, without reading ahead. */
function* withFirst(first: CsvRow, rest: Iterable<CsvRow>): Generator<CsvRow> {
  yield first;
  yield* rest;
}

/** The delimiter and the header setting, checked: both come with the request. */
function csvSettings(options: CsvOptions): { delimiter: string; header: boolean } {
  const { delimiter = ",", header = true } = options as { delimiter?: unknown; header?: unknown };
  if (typeof delimiter !== "string" || !DELIMITERS.includes(delimiter)) {
    throw dataError("option", 'The delimiter must be ",", ";", a tab or "|".');
  }
  if (typeof header !== "boolean")
    throw dataError("option", "The header setting must be true or false.");
  return { delimiter, header };
}

function read(input: Uint8Array | string, options: CsvOptions, limits: DataLimits): Table {
  const reading = readingOf(options);
  const { delimiter, header } = csvSettings(options);
  const lines = csvRows(decode(input, limits), delimiter, limits);
  const first = lines.next();
  if (first.done === true) return { columns: [], rows: [] };
  const columns = header
    ? inColumns(first.value.fields, () => headerNames(first.value))
    : generatedNames(first.value.fields.length);
  const types = columns.map((name) => reading.typeOf(name));
  const hint = delimiterHint(otherDelimiter(first.value.fields, delimiter));
  const rows = inColumns(columns, () =>
    readRows(header ? lines : withFirst(first.value, lines), types, reading, { limits, hint }),
  );
  return { columns, rows };
}

/**
 * The rows after the header, each as wide as the first, typed where the column is declared. A row
 * of another width fails with `hint` after its message: what the first row says about the delimiter.
 */
function readRows(
  lines: Iterable<CsvRow>,
  types: readonly (ColumnType | undefined)[],
  reading: Reading,
  { limits, hint }: { limits: DataLimits; hint: string },
): Cell[][] {
  const columns = types.length;
  const rows: Cell[][] = [];
  for (const line of lines) {
    const place = { row: rows.length + 1, line: line.line };
    checkRows(place.row, columns, limits);
    if (line.fields.length !== columns) {
      throw dataError(
        "shape",
        `The row has ${String(line.fields.length)} values; the first row has ${String(columns)}.${hint}`,
        place,
      );
    }
    rows.push(rowCells(line.fields, types, reading, place));
  }
  return rows;
}

/** A CSV reader with the operator's limits. */
export const createCsvReader: ReaderFactory<Reader<CsvOptions>> = (given) => {
  const limits = limitsOf(given);
  return { format: "csv", read: (input, options = {}) => read(input, options, limits) };
};

/** A CSV reader with the default limits. */
export const csvReader = createCsvReader();
