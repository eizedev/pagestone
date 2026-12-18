// Values and formats of a block, turned into what the formatter module needs. A format error
// becomes a BlockError that names the block's field.
import {
  DECIMAL_DIGITS,
  decimalOfNumber,
  fitsDecimalDigits,
  parseDecimal,
  type Decimal,
} from "../decimal/decimal.ts";
import {
  numberFormat,
  wallTimeFormat,
  type DateFormatSpec,
  type NumberFormatOptions,
  type NumberFormatSpec,
} from "../locale/format.ts";
import type { ResolvedLocale } from "../locale/resolve.ts";
import type { DecimalValue } from "../schema/types.ts";
import type { WallTime } from "../data/table.ts";
import { LocaleError } from "../locale/errors.ts";
import { BlockError } from "./limits.ts";

/**
 * The exact decimal of a block's value: a decimal text, or a number as JavaScript writes it. A
 * number holds no more digits than a text may (DECIMAL_DIGITS), so 1e300 or 5e-324 fails here.
 */
export function decimalValue(value: DecimalValue, path: string): Decimal {
  let decimal: Decimal | undefined;
  if (typeof value === "string") decimal = parseDecimal(value);
  else if (Number.isFinite(value)) decimal = decimalOfNumber(value);
  if (decimal === undefined || !fitsDecimalDigits(decimal)) {
    throw new BlockError(
      "block-value",
      `The value is not a decimal such as 1234.50, with up to ${String(DECIMAL_DIGITS.whole)} digits before the point and ${String(DECIMAL_DIGITS.fraction)} after.`,
      path,
    );
  }
  return decimal;
}

/** Runs `make`, and turns a LocaleError into a BlockError at `path`. */
function checked<T>(make: () => T, path: string): T {
  try {
    return make();
  } catch (error) {
    if (error instanceof LocaleError) throw new BlockError("block-format", error.message, path);
    throw error;
  }
}

/**
 * `show`, with the RangeError of a value no format can show (NaN, an invalid date) as a
 * BlockError at `path`. The readers never give such a value; code that builds a table may.
 */
function shown<T>(show: (value: T) => string, path: string): (value: T) => string {
  return (value) => {
    try {
      return show(value);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      throw new BlockError("block-value", "Holds a value that is no finite number or date.", path);
    }
  };
}

/** The number function of a block's format, at `path` in the block. */
export function formatOf(
  locale: ResolvedLocale,
  format: NumberFormatSpec | undefined,
  path: string,
  options?: NumberFormatOptions,
): (value: number | Decimal) => string {
  return shown(
    checked(() => numberFormat(locale, format, options), path),
    path,
  );
}

/** The date function of a block's format, at `path` in the block. */
export function dateFormatOf(
  locale: ResolvedLocale,
  format: DateFormatSpec | undefined,
  path: string,
): (value: WallTime) => string {
  return shown(
    checked(() => wallTimeFormat(locale, format), path),
    path,
  );
}

/**
 * What a cell that is no number holds, for a message after "Row n", and what to do where a type
 * helps: text is what a CSV column, or numbers written as JSON strings, hold until the data set's
 * types say number, an empty CSV cell too. `empty` is what an empty cell then is, such as a gap.
 */
export function noNumber(cell: string | boolean | WallTime, empty: string): string {
  const types = "Give the column the type number in the data set's types";
  if (cell === "")
    return `holds empty text, not a number. ${types}: an empty cell is then ${empty}.`;
  if (typeof cell === "string") return `holds text, not a number. ${types}.`;
  if (typeof cell === "boolean") return "holds true or false, not a number.";
  return cell.kind === "date"
    ? "holds a date, not a number."
    : "holds a date and time, not a number.";
}
