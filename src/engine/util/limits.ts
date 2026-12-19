// The check of limits an operator gives in place of their defaults, for every table of limits that
// renderPdf takes in its options: the print budget, and the limits of each data set, of all data
// sets of a request, of each text block, diagram and chart. The settings' check (settings/check.ts)
// keeps a wrong value from reaching it; code that calls the engine directly gets a RangeError that
// names the limit, before any data is read.

/**
 * `defaults` with the `given` limits in their place. Each given name must be one of `defaults`,
 * named `what` in the error, and each limit a whole number of at least `min`. Throws a RangeError
 * naming the limit.
 */
export function limitsWith<T extends { readonly [K in keyof T]: number }>(
  defaults: T,
  given: Partial<T> = {},
  { min = 1, what = "limit" }: { readonly min?: number; readonly what?: string } = {},
): T {
  for (const name of Object.keys(given)) {
    if (!Object.hasOwn(defaults, name)) throw new RangeError(`${name} is no ${what}`);
  }
  const limits = { ...defaults, ...given };
  for (const [name, limit] of Object.entries(limits) as [string, number][]) {
    if (!Number.isSafeInteger(limit) || limit < min) {
      throw new RangeError(`${name} must be a whole number of at least ${String(min)}`);
    }
  }
  return Object.freeze(limits);
}
