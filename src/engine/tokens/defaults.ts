// The default design's tokens as numbers, read from the CSS text the generator wrote
// (generated/default.ts): for code that reckons with a token where the request's design has none.
import { tokens as defaults } from "./generated/default.ts";
import { DIMENSION_UNITS, points, type DimensionUnit } from "./values.ts";

const LENGTH = new RegExp(`^(-?\\d+(?:\\.\\d+)?)(${DIMENSION_UNITS.join("|")})$`);

/** The CSS text the generator wrote for a token of the default design, if it has the token. */
export function defaultText(path: readonly string[]): string | undefined {
  let node: unknown = defaults;
  for (const key of path) {
    if (typeof node !== "object" || node === null || !Object.hasOwn(node, key)) return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return typeof node === "string" ? node : undefined;
}

/** A length of the default design, in points. */
export function defaultLength(name: string): number {
  const text = defaultText(name.split("."));
  const match = text === undefined ? null : LENGTH.exec(text);
  if (match === null) throw new Error(`The default design has no length ${name}`);
  return points({ value: Number(match[1]), unit: match[2] as DimensionUnit });
}

/** A number of the default design, such as a line height. */
export function defaultNumber(name: string): number {
  const value = Number(defaultText(name.split(".")));
  if (!Number.isFinite(value)) throw new Error(`The default design has no number ${name}`);
  return value;
}
