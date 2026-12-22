// The table a data reader returns, and the types a request can declare for its columns.
// Rows are arrays in the order of `columns`, so no name from the data ever becomes an object key.

/** The types a column can be declared with, in the order the docs list them. */
export const COLUMN_TYPES = ["text", "number", "date", "datetime"] as const;

/** The type of a column. A column without a declared type keeps the values as the format gives them. */
export type ColumnType = (typeof COLUMN_TYPES)[number];

/**
 * A date or a date with a time as a wall clock shows it, without a time zone: `ms` counts the
 * milliseconds from 1970-01-01T00:00 to that wall clock as if it were UTC. Format it with
 * `timeZone: "UTC"`, never in the machine's zone.
 */
export interface WallTime {
  readonly kind: "date" | "datetime";
  readonly ms: number;
}

/** One value of a table: null for a JSON null or a missing key, and for a blank typed value. */
export type Cell = string | number | boolean | null | WallTime;

export interface Table {
  /** The column names, in order. */
  readonly columns: readonly string[];
  /** The rows, each with one value per column. */
  readonly rows: readonly (readonly Cell[])[];
  /**
   * What to do when a column is missing, where the way the data was read says it: a CSV that looks
   * read with the wrong delimiter, or one without a header row.
   */
  readonly columnAdvice?: string;
}
