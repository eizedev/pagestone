// The table a data reader returns, and the types a report schema can declare for its columns.
// Rows are arrays in the order of `columns`, so no name from the data ever becomes an object key.

/** The type of a column. A column without a declared type keeps the values as the format gives them. */
export type ColumnType = "text" | "number" | "date" | "datetime";

/**
 * A date or a date with a time as a wall clock shows it, without a time zone: `ms` counts the
 * milliseconds from 1970-01-01T00:00 to that wall clock as if it were UTC. Format it with
 * `timeZone: "UTC"`, never in the machine's zone.
 */
export interface WallTime {
  readonly kind: "date" | "datetime";
  readonly ms: number;
}

/** One value of a table. A blank value is null. */
export type Cell = string | number | boolean | null | WallTime;

export interface Table {
  /** The column names, in order. */
  readonly columns: readonly string[];
  /** The rows, each with one value per column. */
  readonly rows: readonly (readonly Cell[])[];
}

/** The declared type of a column, looked up as an own property only. */
export function declaredType(
  types: Readonly<Record<string, ColumnType>> | undefined,
  column: string,
): ColumnType | undefined {
  return types !== undefined && Object.hasOwn(types, column) ? types[column] : undefined;
}
