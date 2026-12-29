// The data sets of a render request, read into tables for the blocks. Each data set's content is
// inline in the request or comes from its interface under the data set's name: an upload for REST
// and MCP, a file for the command line. Either way it is read by the reader of its format, with the
// operator's limits, so inline content counts against the same limits as an upload, and all of
// them together against the request's (REQUEST_DATA_LIMITS). A data set never has its content
// twice, and no content is left over without a data set: Pagestone never picks one silently.
import { carryNames, nameColumns, nameDataSet } from "../problem-names.ts";
import type { DataSet } from "../schema/types.ts";
import type { Warn } from "../warnings.ts";
import { createCsvReader, delimiterAdvice, delimiterWarning, type CsvOptions } from "./csv.ts";
import { atLimit } from "../settings/raise.ts";
import { DataError, type DataErrorCode } from "./errors.ts";
import { createJsonReader } from "./json.ts";
import { dataLimitsWith, limitsOf, type DataLimits } from "./limits.ts";
import { readingOf } from "./options.ts";
import type { ColumnType, Table } from "./table.ts";

/**
 * The limits of all data sets of one request together; DATA_LIMITS hold for each on its own. The
 * operator sets them, never a caller. Uploads and files are not part of the request document, so
 * the size of a request does not bound them: these do.
 */
export interface RequestDataLimits {
  /** Bytes of all contents together, inline and supplied, checked before any is read. */
  readonly bytes: number;
  /** Cells of all tables together, checked as each data set is read. */
  readonly cells: number;
}

/**
 * Room for a few data sets of the largest size, or one and a dozen small ones. Several data sets
 * cost what one of their cells does, so these, not the count of data sets, bound the memory
 * (docs/concepts/data.md).
 */
export const REQUEST_DATA_LIMITS: RequestDataLimits = Object.freeze({
  bytes: 32 * 1024 * 1024,
  cells: 2_000_000,
});

/**
 * The most bytes of a request document, by default: the command line's bound on a request file
 * and the default of the server's setting `limits.requestBytes`. It is checked before the
 * document is parsed, so a wrong file, such as a large log, is refused unread. Inline data sets
 * hold at most REQUEST_DATA_LIMITS.bytes together; twice that leaves room for the report, which
 * for a hundred pages is well under 1 MiB.
 */
export const REQUEST_BYTES = 2 * REQUEST_DATA_LIMITS.bytes;

type Readers = Record<DataSet["format"], ReturnType<typeof createCsvReader>>;

/** The default totals with the given ones in their place; each must be a whole number of at least 1. */
const totalOf = (given?: Partial<RequestDataLimits>) =>
  dataLimitsWith(REQUEST_DATA_LIMITS, given, "total");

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
   * The operator's limits in place of the defaults (DATA_LIMITS), for each data set on its own:
   * the settings limits.data.*.
   */
  readonly limits?: Partial<DataLimits>;
  /**
   * The operator's limits of all data sets together, in place of REQUEST_DATA_LIMITS: the
   * settings limits.data.totalBytes and limits.data.totalCells.
   */
  readonly total?: Partial<RequestDataLimits>;
  /**
   * Whether the data sets are those of a report on the server: their caller sees neither `types` nor
   * `minRows`, so an error says what the report needs instead of pointing there.
   */
  readonly onServer?: boolean;
  /** What takes the warnings of the data sets, such as data-delimiter. Without it, none warns. */
  readonly warn?: Warn;
}

/** The reading options of a data set: what the request declares, and the resolved time zone. */
function optionsOf(set: DataSet, timeZone: string): CsvOptions {
  const types: Record<string, ColumnType> = Object.fromEntries(
    (set.types ?? []).flatMap(({ column, type }) => (type === undefined ? [] : [[column, type]])),
  );
  const required = (set.types ?? []).filter((entry) => entry.required).map(({ column }) => column);
  return {
    types,
    required,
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
      "data-content",
      "The data set has no content: neither inline nor as an upload or a file.",
      {},
      path,
    );
  }
  if (set.content !== undefined && supplied !== undefined) {
    throw new DataError(
      "data-content",
      "The data set has content inline and as an upload or a file; send it once.",
      {},
      path,
    );
  }
  return content;
}

/** What to do about a declared column the data does not have, with or without a header row. */
const COMPARE =
  "Compare the names in `types` with those in the data, for CSV its header row. Capitals count.";
const GIVE_COLUMN =
  "Give the data a column of that name, for CSV in its header row. Capitals count. The list of reports has the columns each report needs.";
const NO_HEADER =
  "The data set has `header` false: its columns are named `column1`, `column2` and so on.";

/**
 * What a caller of a report on the server does about an error, where the hint of its code tells to
 * change the description, which only the operator can.
 */
const CALLER_HINTS: Readonly<Partial<Record<DataErrorCode, string>>> = {
  "data-value": "Fix the value at the row and column the message names.",
  "data-value-missing": "Send the value at the row and column the message names.",
  "data-too-few-rows": "Check that the data is complete, such as an export that stopped early.",
};

/** The error with the hint for such a caller, if it is one. */
function hinted(error: DataError, onServer: boolean): DataError {
  const hint = onServer ? CALLER_HINTS[error.code] : undefined;
  if (hint !== undefined) error.hint = hint;
  return error;
}

/** What the way `set` was read says about a column missing from its `table`, if anything. */
function columnAdvice(set: DataSet, table: Table, reading: CsvOptions): string | undefined {
  if (set.format !== "csv") return undefined;
  return delimiterAdvice(table, reading) ?? (set.header === false ? NO_HEADER : undefined);
}

/**
 * Fails when a column the data set declares a type for is not in its table. Data without columns,
 * such as an empty JSON array from an empty query, has nothing to check, unless it has rows, which
 * then lack a required column.
 */
function checkDeclared(set: DataSet, table: Table, path: string, onServer: boolean): void {
  const bare = table.columns.length === 0;
  const columns = new Set(table.columns);
  set.types?.forEach(({ column, required = false }, index) => {
    if (columns.has(column) || (bare && !(required && table.rows.length > 0))) return;
    const [message, at, compare] = onServer
      ? ["The data lacks a column the report needs.", path, GIVE_COLUMN]
      : [
          "The data has no column of the name this entry declares a type for.",
          `${path}/types/${String(index)}`,
          COMPARE,
        ];
    const error = new DataError("data-option", message, {}, at);
    error.hint = table.columnAdvice ?? compare;
    throw nameColumns(error, column);
  });
}

/** Fails when the table has fewer rows than the data set's `minRows`, such as half a file. */
function checkMinRows(set: DataSet, table: Table, path: string, onServer: boolean): void {
  const { minRows = 0 } = set;
  const rows = table.rows.length;
  if (rows >= minRows) return;
  const message = `The data has ${String(rows)} ${rows === 1 ? "row" : "rows"}; the data set requires at least ${String(minRows)}.`;
  throw hinted(new DataError("data-too-few-rows", message, {}, path), onServer);
}

/** Fails on an upload or a file for a name no data set of the request has. */
function checkUploads(sets: readonly DataSet[], contents: ReadonlyMap<string, unknown>): void {
  const declared = new Set(sets.map(({ name }) => name));
  const stray = [...contents.keys()].find((name) => !declared.has(name));
  if (stray !== undefined) {
    const error = new DataError(
      "data-content",
      "An upload or a file came for a data set the request does not name.",
      {},
      "/data",
    );
    throw nameDataSet(error, stray);
  }
}

/** Fails when the data sets together are over the request's byte limit, before any is read. */
function checkTotalBytes(contents: readonly (Uint8Array | string)[], total: RequestDataLimits) {
  const bytes = contents.reduce(
    (sum, content) =>
      sum + (typeof content === "string" ? Buffer.byteLength(content, "utf8") : content.byteLength),
    0,
  );
  if (bytes > total.bytes) {
    const message = `The data sets have ${String(bytes)} bytes together; the limit is ${String(total.bytes)}. Nothing was read.`;
    const met = { setting: "limits.data.totalBytes", limit: total.bytes } as const;
    throw atLimit(new DataError("data-too-large", message, {}, "/data"), met);
  }
}

/**
 * Reads the data sets of a request that passed validation into a table per name. A block finds
 * its data set with the map's `get` (BlockContext.data). Throws a DataError whose `path` names the
 * data set in the request, or "/data" for all of them; its message holds no value from the data,
 * and names a column only with render.namesInProblems (problem-names.ts).
 */
export function readDataSets(
  sets: readonly DataSet[] = [],
  options: DataSetOptions,
): ReadonlyMap<string, Table> {
  const { onServer = false } = options;
  const limits = limitsOf(options.limits);
  const total = totalOf(options.total);
  // the time zone is the request's, not a data set's: an error here has no data set path
  readingOf({ timeZone: options.timeZone });
  const readers: Readers = { json: createJsonReader(limits), csv: createCsvReader(limits) };
  const contents = options.contents ?? new Map<string, never>();
  checkUploads(sets, contents);
  const found = sets.map((set, index) => {
    // an own property only, for code that passes a request no validation saw
    if (!Object.hasOwn(readers, set.format)) throw new TypeError("Not a known data format.");
    return { set, content: contentOf(set, contents.get(set.name), `/data/${String(index)}`) };
  });
  checkTotalBytes(
    found.map(({ content }) => content),
    total,
  );
  const tables = new Map<string, Table>();
  let cells = 0;
  found.forEach(({ set, content }, index) => {
    const path = `/data/${String(index)}`;
    let table: Table;
    const reading = optionsOf(set, options.timeZone);
    try {
      table = readers[set.format].read(content, reading);
    } catch (error) {
      if (!(error instanceof DataError)) throw error;
      const placed = new DataError(error.code, error.message, error.place, path);
      carryNames(error, placed);
      if (error.met !== undefined) atLimit(placed, error.met);
      throw hinted(placed, onServer);
    }
    const advice = columnAdvice(set, table, reading);
    if (advice !== undefined) table = { ...table, columnAdvice: advice };
    checkDeclared(set, table, path, onServer);
    checkMinRows(set, table, path, onServer);
    const warned = set.format === "csv" ? delimiterWarning(table, reading, path) : undefined;
    if (warned !== undefined) options.warn?.(warned);
    cells += table.rows.length * table.columns.length;
    if (cells > total.cells) {
      const message = `The data sets hold more than ${String(total.cells)} cells together, the limit.`;
      const met = { setting: "limits.data.totalCells", limit: total.cells } as const;
      throw atLimit(new DataError("data-too-many-cells", message, {}, "/data"), met);
    }
    tables.set(set.name, table);
  });
  return tables;
}
