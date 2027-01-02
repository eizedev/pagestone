// The checks of one field of a chart from a caller: an object, a list, a number, a flag or a text.
// check.ts puts them together for each chart type.
import { isPlainObject } from "../util/plain-object.ts";
import {
  CHART_VALUE_MAX,
  ChartError,
  overChart,
  type ChartErrorCode,
  type ChartLimits,
} from "./limits.ts";

export type Fields = Readonly<Record<string, unknown>>;

export function shape(message: string): never {
  throw new ChartError("chart-shape", message);
}

/**
 * A ChartError for the part of the chart at `at`, such as `/series/0/values/2`: `what` names the
 * part, `fault` says what is wrong with it. The block that built the chart names the part in its
 * own words (blocks/chart-errors.ts).
 */
export function partError(
  code: ChartErrorCode,
  at: string,
  what: string,
  fault: string,
): ChartError {
  const error = new ChartError(code, `${what} ${fault}`);
  error.path = at;
  error.fault = fault;
  return error;
}

/**
 * The own fields of a plain object, or a chart-shape error. With `allowed`, any other field is an
 * error too. A field from Object.prototype is no field of the chart.
 */
export function fields(value: unknown, what: string, allowed?: readonly string[]): Fields {
  if (!isPlainObject(value)) shape(`${what} must be an object.`);
  const own = Object.entries(value);
  if (allowed && own.some(([key]) => !allowed.includes(key))) {
    shape(`${what} has a field it does not know.`);
  }
  return Object.fromEntries(own);
}

/**
 * A list of at most `most` entries, counted before it is copied: over it, a ChartError with
 * `code`. A hole of a sparse array becomes undefined, so it fails the check of its entry.
 */
export function list(
  value: unknown,
  what: string,
  at: string,
  most: number,
  code: ChartErrorCode,
): readonly unknown[] {
  if (!Array.isArray(value)) return shape(`${what} must be a list.`);
  if (value.length > most) {
    throw overChart(partError(code, at, what, `has more than ${String(most)} entries.`), most);
  }
  return Array.from(value as unknown[]);
}

export function flag(value: unknown, what: string): boolean | undefined {
  if (value === undefined || typeof value === "boolean") return value;
  return shape(`${what} must be true or false.`);
}

export function finite(value: unknown, what: string, at: string, max = CHART_VALUE_MAX): number {
  if (typeof value === "number" && Math.abs(value) <= max) return value;
  throw partError(
    "chart-value",
    at,
    what,
    `must be a number from -${String(max)} to ${String(max)}.`,
  );
}

// C0 and C1 control characters, apart from the line break, which starts a new line in a label
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g;

/** A label as text, without control characters, within the length limit. */
export function text(value: unknown, what: string, at: string, limits: ChartLimits): string {
  if (typeof value !== "string") return shape(`${what} must be text.`);
  const tooLong = () =>
    overChart(
      partError(
        "chart-label-too-long",
        at,
        what,
        `is longer than ${String(limits.labelLength)} characters.`,
      ),
      limits.labelLength,
    );
  // a character is one or two UTF-16 units: a longer string is over the limit without a look at it
  if (value.length > 2 * limits.labelLength) throw tooLong();
  const clean = value.replace(CONTROL, "");
  // counted in characters (code points), so a label in any script has the same room
  if (Array.from(clean).length > limits.labelLength) throw tooLong();
  return clean;
}

/** The fields that are set; exactOptionalPropertyTypes keeps `undefined` out of an optional field. */
export function defined<T extends Record<string, unknown>>(
  options: T,
): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}
