// The errors of the data readers. A message says in plain words what was refused and where, by row,
// line and column number and by counts. It never holds a value from the data, and a column name or
// the data set's name only with render.namesInProblems, which renderPdf adds (problem-names.ts):
// both can be customer data, and messages reach logs and answers.
import type { LimitMet } from "../settings/raise.ts";

/** What a data reader refused. Each code becomes a Problem Details type in the REST API later. */
export type DataErrorCode =
  /** The input is larger than the byte limit. */
  | "data-too-large"
  /** More rows than the row limit. */
  | "data-too-many-rows"
  /** More columns than the column limit. */
  | "data-too-many-columns"
  /** More cells (rows times columns) than the cell limit. */
  | "data-too-many-cells"
  /** The bytes are not UTF-8. */
  | "data-encoding"
  /** The text is no valid JSON, or no valid CSV: a quote not closed, text after a closing quote. */
  | "data-syntax"
  /** The data is not a table: JSON that is no array of objects, a nested value, a short CSV row. */
  | "data-shape"
  /** A column without a name, or two columns with the same name. */
  | "data-header"
  /** A value that does not match the type its column is declared with. */
  | "data-value"
  /** A blank value in a column the request declares as required. */
  | "data-value-missing"
  /** Fewer rows than the request says the data set has at least. */
  | "data-too-few-rows"
  /** An option the reader cannot use, such as an unknown delimiter or time zone. */
  | "data-option"
  /** A data set without content, with content twice, or content for a data set no request names. */
  | "data-content";

/** Where in the data an error is: numbers only, counted from 1. */
export interface DataErrorPlace {
  /** The data row, without the header row. */
  readonly row?: number;
  /** The line of the CSV text, for CSV. */
  readonly line?: number;
  /** The column, in the order the reader found the columns. */
  readonly column?: number;
}

/**
 * An error of a data reader, with a code callers can react to. `path` points to the data set in
 * the request (JSON Pointer, such as "/data/1"), or is "" when no request is involved.
 */
export class DataError extends Error {
  readonly code: DataErrorCode;
  readonly place: DataErrorPlace;
  readonly path: string;
  /** For a code of a limit: which one, for the problem's hint. */
  met?: LimitMet;
  /** What to do about it, where the message alone does not say. */
  hint?: string;

  constructor(code: DataErrorCode, message: string, place: DataErrorPlace = {}, path = "") {
    super(message);
    this.name = "DataError";
    this.code = code;
    this.place = place;
    this.path = path;
  }
}

/** "row 3, line 4, column 2: " for the parts of a place that are known. */
function where(place: DataErrorPlace): string {
  const parts: string[] = [];
  if (place.row !== undefined) parts.push(`row ${String(place.row)}`);
  if (place.line !== undefined) parts.push(`line ${String(place.line)}`);
  if (place.column !== undefined) parts.push(`column ${String(place.column)}`);
  return parts.length === 0 ? "" : `${parts.join(", ")}: `;
}

/** A DataError whose message starts with its place. */
export function dataError(
  code: DataErrorCode,
  text: string,
  place: DataErrorPlace = {},
): DataError {
  return new DataError(code, where(place) + text, place);
}
