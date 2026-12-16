// The data sets of a render request, read into tables for the blocks. Each data set's content is
// inline in the request or comes from its interface under the data set's name: an upload for REST
// and MCP, a file for the command line. Either way it is read by the reader of its format, with the
// operator's limits, so inline content counts against the same limits as an upload. A data set
// never has its content twice, and no content is left over without a data set: Pagestone never
// picks one silently.
import type { DataSet } from "../schema/types.ts";
import { createCsvReader, type CsvOptions } from "./csv.ts";
import { DataError } from "./errors.ts";
import { createJsonReader } from "./json.ts";
import { limitsOf, type DataLimits } from "./limits.ts";
import type { ColumnType, Table } from "./table.ts";

export interface DataSetOptions {
  /**
   * The IANA time zone a datetime with an offset is shown in: the one resolveLocale gives for the
   * request (locale/resolve.ts).
   */
  readonly timeZone: string;
  /**
   * The content of the data sets without inline content, by name, as the interface received it:
   * an upload, or a file the command line was given. The bytes are read as UTF-8.
   */
  readonly contents?: ReadonlyMap<string, Uint8Array | string>;
  /**
   * The operator's limits in place of the defaults (DATA_LIMITS), for each data set on its own.
   * They become a server setting with #30; until then the code that renders passes them.
   */
  readonly limits?: Partial<DataLimits>;
}

/** The reading options of a data set: what the request declares, and the resolved time zone. */
function optionsOf(set: DataSet, timeZone: string): CsvOptions {
  const types: Record<string, ColumnType> = Object.fromEntries(
    (set.columns ?? []).map(({ column, type }) => [column, type]),
  );
  return {
    types,
    timeZone,
    ...(set.decimal === undefined ? {} : { decimal: set.decimal }),
    ...(set.delimiter === undefined ? {} : { delimiter: set.delimiter }),
    ...(set.header === undefined ? {} : { header: set.header }),
  };
}

/** The content of one data set: inline or supplied, exactly one of them. */
function contentOf(set: DataSet, supplied: Uint8Array | string | undefined, path: string) {
  const content = set.content ?? supplied;
  if (content === undefined) {
    throw new DataError(
      "content",
      "The data set has no content: neither inline nor as an upload or a file.",
      {},
      path,
    );
  }
  if (set.content !== undefined && supplied !== undefined) {
    throw new DataError(
      "content",
      "The data set has content inline and as an upload or a file; send it once.",
      {},
      path,
    );
  }
  return content;
}

/** Fails when a column the data set declares a type for is not in its table. */
function checkDeclared(set: DataSet, table: Table, path: string): void {
  const columns = new Set(table.columns);
  set.columns?.forEach(({ column }, index) => {
    if (columns.has(column)) return;
    throw new DataError(
      "option",
      "The data has no column of the name this entry declares a type for.",
      {},
      `${path}/columns/${String(index)}`,
    );
  });
}

/**
 * Reads the data sets of a request that passed validation into a table per name. A block finds
 * its data set with the map's `get` (BlockContext.data). Throws a DataError whose `path` names the
 * data set in the request; its message holds no value and no column name from the data.
 */
export function readDataSets(
  sets: readonly DataSet[] | undefined,
  options: DataSetOptions,
): ReadonlyMap<string, Table> {
  const limits = limitsOf(options.limits);
  const readers = { json: createJsonReader(limits), csv: createCsvReader(limits) };
  const contents = options.contents ?? new Map<string, never>();
  const declared = new Set(sets?.map(({ name }) => name));
  if ([...contents.keys()].some((name) => !declared.has(name))) {
    throw new DataError(
      "content",
      "An upload or a file came for a data set the request does not name.",
      {},
      "/data",
    );
  }
  const tables = new Map<string, Table>();
  sets?.forEach((set, index) => {
    const path = `/data/${String(index)}`;
    // an own property only, for code that passes a request no validation saw
    if (!Object.hasOwn(readers, set.format)) throw new TypeError("Not a known data format.");
    const content = contentOf(set, contents.get(set.name), path);
    let table: Table;
    try {
      table = readers[set.format].read(content, optionsOf(set, options.timeZone));
    } catch (error) {
      if (!(error instanceof DataError)) throw error;
      throw new DataError(error.code, error.message, error.place, path);
    }
    checkDeclared(set, table, path);
    tables.set(set.name, table);
  });
  return tables;
}
