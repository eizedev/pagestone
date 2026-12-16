// A check every part of the engine needs for caller input: whether a value is an object as JSON
// makes it. The data readers and the locale settings both use it.

/** An object as JSON makes it: no array, no Date, Map or class instance. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
