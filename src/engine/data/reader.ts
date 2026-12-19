// The interface every data reader implements: input in, a table out. JSON and CSV are the built-in
// readers (json.ts, csv.ts); another format, such as XLSX later, adds a reader of its own.
import type { DataLimits } from "./limits.ts";
import type { ReadOptions } from "./options.ts";
import type { Table } from "./table.ts";

/**
 * Reads one data set into a table. It checks the limits before the work they guard, and every
 * problem is a DataError whose message holds no value and no column name from the data;
 * renderPdf adds the column's name with render.namesInProblems (problem-names.ts).
 */
export interface Reader<Options extends ReadOptions = ReadOptions> {
  /** The format's name, as a request names it. */
  readonly format: string;
  /**
   * Reads bytes (UTF-8, with or without a byte order mark) or text that is already decoded, with
   * the options that come with the request. The limits are bound when the reader is made.
   */
  read(input: Uint8Array | string, options?: Options): Table;
}

/**
 * Makes a reader with the operator's limits in place of the defaults (DATA_LIMITS) they name. A
 * caller never sets limits, so they are no argument of `read`. A reader of a packed format such as
 * XLSX also limits the bytes it unpacks, not only the bytes it gets.
 */
export type ReaderFactory<R extends Reader<never>> = (limits?: Partial<DataLimits>) => R;
