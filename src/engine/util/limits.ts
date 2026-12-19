// The check of limits an operator gives in place of their defaults, for every table of limits that
// renderPdf takes in its options: the print budget, and the limits of each data set, of all data
// sets of a request, of each text block, diagram and chart. The settings' check (settings/check.ts)
// keeps a wrong value from reaching it; code that calls the engine directly gets a RangeError that
// names the limit, before any data is read.

/** How limitsWith names and bounds the limits of one table. */
interface LimitsOptions {
  /** The option that holds the table, such as `dataLimits`, which the error names before the limit. */
  readonly option?: string;
  /** The least value of each limit. */
  readonly min?: number;
  /** What a name of the table is, in the error for a name it does not know. */
  readonly what?: string;
}

/**
 * `defaults` with the `given` limits in their place. Each given name must be one of `defaults`,
 * and each limit a whole number of at least `min`. Throws a RangeError naming the option and the
 * limit, such as `dataLimits.rows`.
 */
export function limitsWith<T extends { readonly [K in keyof T]: number }>(
  defaults: T,
  given: Partial<T> = {},
  { option, min = 1, what = "limit" }: LimitsOptions = {},
): T {
  const named = (name: string) => (option === undefined ? name : `${option}.${name}`);
  // a JavaScript caller may pass null or a number where the types ask for an object
  const table: unknown = given;
  if (typeof table !== "object" || table === null || Array.isArray(table)) {
    throw new RangeError(`${option ?? "the limits"} must be an object of limits`);
  }
  for (const name of Object.keys(given)) {
    if (!Object.hasOwn(defaults, name)) throw new RangeError(`${named(name)} is no ${what}`);
  }
  const limits = { ...defaults, ...given };
  for (const [name, limit] of Object.entries<number>(limits)) {
    if (!Number.isSafeInteger(limit) || limit < min) {
      throw new RangeError(`${named(name)} must be a whole number of at least ${String(min)}`);
    }
  }
  return Object.freeze(limits);
}
