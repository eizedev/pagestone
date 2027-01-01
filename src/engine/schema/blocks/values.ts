// Parts several block schemas share: exact numbers, and the formats of numbers and dates that
// locale/format.ts reads.
import { DECIMAL_DIGITS, DECIMAL_PATTERN } from "../../decimal/decimal.ts";
import { object, text } from "../build.ts";
import { LIMITS } from "../limits.ts";
import { WHOLE_PLACEHOLDER } from "../../values/placeholders.ts";

/** A number, or an exact decimal written as text, such as "1234.50". */
export function decimal<const D extends string>(description: D) {
  return {
    description,
    anyOf: [
      {
        type: "number",
        description: `A number, such as 99.95, with up to ${String(DECIMAL_DIGITS.whole)} digits before the point and ${String(DECIMAL_DIGITS.fraction)} after.`,
      },
      {
        type: "string",
        description: `An exact decimal as text: an optional minus, up to ${String(DECIMAL_DIGITS.whole)} digits, and up to ${String(DECIMAL_DIGITS.fraction)} after a point, such as "1234.50". Use it for amounts.`,
        pattern: DECIMAL_PATTERN,
      },
    ],
  } as const;
}

/**
 * A number of a key figure, or the target of a chart: as decimal() describes it, or the placeholder of a named value. One
 * text form holds both, so a text that is neither fails with `pattern` and says what fits.
 */
export function figure<const D extends string>(description: D) {
  const [number, text] = decimal(description).anyOf;
  return {
    description: `${description} Or the placeholder of a named value of the type number, such as {{uptime}}.`,
    anyOf: [
      number,
      {
        ...text,
        description: `${text.description} Or {{name}} for a value the report declares.`,
        pattern: `${DECIMAL_PATTERN}|${WHOLE_PLACEHOLDER}`,
      },
    ],
  } as const;
}

/** A word or a short phrase the block prints, in the report's language. */
export function label<const D extends string>(description: D) {
  return { ...text(description, LIMITS.title), minLength: 1 } as const;
}

const COLUMN_NAMES = new WeakSet();

/** The name of a column of a data set. */
export function columnName<const D extends string>(description: D) {
  const schema = { ...text(description, LIMITS.title), minLength: 1 } as const;
  COLUMN_NAMES.add(schema);
  return schema;
}

/**
 * Whether columnName made this schema, which looks like a label's.
 * @internal for the test that reports/folder.ts knows every field of a column's name
 */
export const isColumnName = (schema: object): boolean => COLUMN_NAMES.has(schema);

/**
 * The name of a data set or of a named value: letters, digits, `_` and `-`, starting with a letter or
 * a digit, so it also works as an upload's field name and in a command line argument without looking
 * like a flag.
 */
export const PLAIN_NAME = "^[A-Za-z0-9][A-Za-z0-9_-]*$";

/** A field that holds such a name. */
export function plainName<const D extends string>(description: D) {
  return {
    type: "string",
    description,
    minLength: 1,
    maxLength: LIMITS.name,
    pattern: PLAIN_NAME,
  } as const;
}

const NUMBER_FORMAT = object(
  "How numbers show. Without it: a plain number in the locale of numbers.",
  {
    style: {
      description:
        "`decimal` (the default), `percent` for a value already in percent (99.95 shows as 99.95%), or `currency`.",
      enum: ["decimal", "percent", "currency"],
    },
    currency: {
      type: "string",
      description: "The ISO 4217 code of a `currency` amount, such as EUR. Needed for `currency`.",
      pattern: "^[A-Z]{3}$",
    },
    digits: {
      type: "integer",
      description:
        "Exactly this many digits after the decimal mark, 0 to 20. Without it: up to 3, or the currency's own.",
      minimum: 0,
      maximum: 20,
    },
    compact: { type: "boolean", description: "Short forms such as 1.2K. Default false." },
  },
  [],
);

const DATE_FORMAT = object(
  "How dates and times show, in the locale of dates.",
  {
    show: {
      description: "`date`, `time` or `datetime`. Without it: what the value holds.",
      enum: ["date", "time", "datetime"],
    },
    style: {
      description: "The length of the date: `short`, `medium` (the default) or `long`.",
      enum: ["short", "medium", "long"],
    },
    seconds: { type: "boolean", description: "Whether a time shows its seconds. Default false." },
  },
  [],
);

// interfaces, so the package's type declarations name each format where a block uses it instead
// of spelling it out again: TypeScript prints an alias of a typeof in full
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the name is the point
export interface NumberFormatSchema extends Readonly<typeof NUMBER_FORMAT> {}
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the name is the point
export interface DateFormatSchema extends Readonly<typeof DATE_FORMAT> {}
export const numberFormat: NumberFormatSchema = NUMBER_FORMAT;
export const dateFormat: DateFormatSchema = DATE_FORMAT;
