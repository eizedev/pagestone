// The limits of one data set. The operator sets them, never a caller. Each is checked before the
// work it guards: the size before the text is decoded or parsed; rows, columns and cells while CSV
// rows are read, and for JSON in a first pass over the text (json-scan.ts) before it is parsed.
// The defaults suit a printed report: 100,000 rows are about 2,000 pages of a plain table, and a
// caller sends prepared data, not raw data to summarise (PRODUCT.md, principle 5). The operator
// sets them (limits.data.*, settings/settings.ts); docs/concepts/data.md says what they cost.
import { atLimit } from "../settings/raise.ts";
import { limitsWith } from "../util/limits.ts";
import { dataError, type DataErrorCode, type DataErrorPlace } from "./errors.ts";

export interface DataLimits {
  /** Bytes of the input, before it is decoded; a string counts its UTF-8 bytes. */
  readonly bytes: number;
  /** Data rows, without the header row. */
  readonly rows: number;
  /** Columns of the table. */
  readonly columns: number;
  /** Rows times columns: what the table holds in memory. */
  readonly cells: number;
}

export const DATA_LIMITS: DataLimits = Object.freeze({
  bytes: 10 * 1024 * 1024,
  rows: 100_000,
  columns: 200,
  cells: 1_000_000,
});

/**
 * `defaults` with the given limits in their place, checked as renderPdf checks them (limitsWith),
 * but refused as a DataError `data-option`, the error of a data reader's options.
 */
export function dataLimitsWith<T extends { readonly [K in keyof T]: number }>(
  defaults: T,
  given: Partial<T> = {},
  option: string,
): T {
  try {
    return limitsWith(defaults, given, { option });
  } catch (error) {
    if (error instanceof RangeError) throw dataError("data-option", `The option ${error.message}.`);
    throw error;
  }
}

/** The default limits with the given ones in their place; each must be a whole number of at least 1. */
export function limitsOf(given: Partial<DataLimits> = {}): DataLimits {
  return dataLimitsWith(DATA_LIMITS, given, "limits");
}

/** The error of data over its limit `name`. */
function over(
  name: keyof DataLimits,
  limits: DataLimits,
  code: DataErrorCode,
  text: string,
  place?: DataErrorPlace,
) {
  const met = { setting: `limits.data.${name}`, limit: limits[name] } as const;
  return atLimit(dataError(code, text, place), met);
}

/** Refuses input over the byte limit, before it is decoded. */
export function checkBytes(size: number, limits: DataLimits): void {
  if (size > limits.bytes) {
    throw over(
      "bytes",
      limits,
      "data-too-large",
      `The data has ${String(size)} bytes; the limit is ${String(limits.bytes)}. Nothing was read.`,
    );
  }
}

/** Refuses a column count over the column limit. */
export function checkColumns(count: number, limits: DataLimits, line?: number): void {
  if (count > limits.columns) {
    const place = line === undefined ? {} : { line };
    throw over(
      "columns",
      limits,
      "data-too-many-columns",
      `The data has more than ${String(limits.columns)} columns, the limit. Nothing was read.`,
      place,
    );
  }
}

/** Refuses a table whose row count, or row count times columns, is over its limit. */
export function checkRows(rows: number, columns: number, limits: DataLimits): void {
  if (rows > limits.rows) {
    throw over(
      "rows",
      limits,
      "data-too-many-rows",
      `The data has more than ${String(limits.rows)} rows, the limit. Nothing was read.`,
    );
  }
  if (rows * columns > limits.cells) {
    throw over(
      "cells",
      limits,
      "data-too-many-cells",
      `The data has more than ${String(limits.cells)} cells (rows times columns), the limit. Nothing was read.`,
    );
  }
}
