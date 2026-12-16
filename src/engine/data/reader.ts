// The interface every data reader implements: input in, a table out. JSON and CSV are the built-in
// readers (json.ts, csv.ts); another format, such as XLSX later, adds a reader of its own.
import type { DataLimits } from "./limits.ts";
import type { ColumnType, Table } from "./table.ts";
import type { ValueOptions } from "./values.ts";

/** What every reader takes besides the input. A report schema provides it. */
export interface ReadOptions extends ValueOptions {
  /**
   * The declared type of each column, by name. Only declared columns are converted; a name the data
   * does not have is ignored here.
   */
  readonly types?: Readonly<Record<string, ColumnType>>;
  /** Limits in place of the defaults (DATA_LIMITS). */
  readonly limits?: Partial<DataLimits>;
}

/**
 * Reads one data set into a table. It checks the limits before the work they guard, and every
 * problem is a DataError whose message holds no value and no column name from the data.
 */
export interface Reader<Options extends ReadOptions = ReadOptions> {
  /** The format's name, as a request names it. */
  readonly format: string;
  /** Reads bytes (UTF-8, with or without a byte order mark) or text that is already decoded. */
  read(input: Uint8Array | string, options?: Options): Table;
}
