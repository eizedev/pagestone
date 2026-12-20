// The default design's tokens as numbers, read from the CSS text the generator wrote
// (generated/default.ts): for code that reckons with a token where the request's design has none.
import { cssName } from "./css.ts";
import { tokens as defaults } from "./generated/default.ts";
import { DIMENSION_UNITS, points, type DimensionUnit } from "./values.ts";

const LENGTH = new RegExp(`^(-?\\d+(?:\\.\\d+)?)(${DIMENSION_UNITS.join("|")})$`);

/** The default design's node at `path`: the CSS text of a token, a group, or undefined. */
function nodeAt(path: readonly string[]): unknown {
  let node: unknown = defaults;
  for (const key of path) {
    if (typeof node !== "object" || node === null || !Object.hasOwn(node, key)) return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

/** The CSS text the generator wrote for a token of the default design, if it has the token. */
export function defaultText(path: readonly string[]): string | undefined {
  const node = nodeAt(path);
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

/**
 * What the default design has at `path`: a token, a group of tokens with the names of its first
 * level, or nothing.
 */
export function defaultNodeAt(
  path: readonly string[],
): { token: true } | { group: string[] } | undefined {
  const node = nodeAt(path);
  if (typeof node === "string") return { token: true };
  return typeof node === "object" && node !== null ? { group: Object.keys(node) } : undefined;
}

/** The path of each token of a tree of CSS text, such as the generated default design. */
function leafPaths(group: object, above: readonly string[] = []): string[][] {
  return Object.entries(group).flatMap(([name, node]: [string, unknown]) =>
    typeof node === "object" && node !== null
      ? leafPaths(node, [...above, name])
      : [[...above, name]],
  );
}

/** The path of the default design's token of each CSS property, such as `--ps-space-4`. */
const PATHS: ReadonlyMap<string, string> = new Map(
  leafPaths(defaults).map((path) => [cssName(path), path.join(".")]),
);

/**
 * The path of the default design's token that has this CSS property, if one has. A design's token
 * takes the place of the default's at the same path; at another path with the same property, the
 * stylesheet would take it and the charts, which read tokens by path, would not (tokens/check.ts).
 */
export function defaultPathOf(property: string): string | undefined {
  return PATHS.get(property);
}
