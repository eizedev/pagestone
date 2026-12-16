// The interface every data reader implements: input in, a table out. JSON and CSV are the built-in
// readers (json.ts, csv.ts); another format, such as XLSX later, adds a reader of its own.
import type { DataLimits } from "./limits.ts";
import type { ReadOptions } from "./options.ts";
import type { Table } from "./table.ts";

/**
 * Reads one data set into a table. It checks the limits before the work they guard, and every
 * problem is a DataError whose message holds no value and no column name from the data.
 */
export interface Reader<Options extends ReadOptions = ReadOptions> {
  /** The format's name, as a request names it. */
  readonly format: string;
  /**
   * Reads bytes (UTF-8, with or without a byte order mark) or text that is already decoded.
   * `options` come with the request; `limits` are the operator's and replace the defaults
   * (DATA_LIMITS) they name. A caller never sets them.
   */
  read(input: Uint8Array | string, options?: Options, limits?: Partial<DataLimits>): Table;
}
