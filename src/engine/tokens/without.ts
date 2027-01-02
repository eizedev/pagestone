// A design without some of its tokens: what is left for the next check when one found problems
// (design-file.ts), so a design's author sees every problem at once and not one kind after the other.
import { isDeepStrictEqual } from "node:util";
import type { SchemaError } from "../schema/errors.ts";
import type { TokenDocument } from "../schema/types.ts";
import { isPlainObject } from "../util/plain-object.ts";

/** The names in a JSON Pointer below `/tokens`, or undefined for another place. */
function namesIn(path: string): string[] | undefined {
  const [first, ...names] = path
    .split("/")
    .slice(1)
    .map((name) => name.replaceAll("~1", "/").replaceAll("~0", "~"));
  return first === "tokens" && names.length > 0 ? names : undefined;
}

/** Takes the token or group at `names` out of `tree`: the whole token for a place inside it. */
function takeOut(tree: Record<string, unknown>, names: readonly string[]): boolean {
  let group = tree;
  for (const [step, name] of names.entries()) {
    if (!Object.hasOwn(group, name)) return false;
    const node = group[name];
    const next = names[step + 1];
    // a group's own $type is what its tokens are read by: without it, they have none
    const ends = next === undefined || (next.startsWith("$") && next !== "$description");
    if (ends || !isPlainObject(node) || "$value" in node)
      return Reflect.deleteProperty(group, name);
    group = node;
  }
  return false;
}

/**
 * The `design`, in the version this release reads, without the tokens at the JSON Pointers `paths` and
 * without any other field. Undefined when that leaves the same design, or its tokens are none.
 */
export function withoutTokens(
  { tokens, ...others }: Readonly<Record<string, unknown>>,
  paths: readonly string[],
): TokenDocument | undefined {
  if (!isPlainObject(tokens) || paths.includes("/tokens")) return undefined;
  const rest = structuredClone(tokens);
  // two problems of one token take it out once
  const taken = paths.map((path) => takeOut(rest, namesIn(path) ?? []));
  const same = !taken.includes(true) && isDeepStrictEqual(others, { schemaVersion: 1 });
  return same ? undefined : ({ schemaVersion: 1, tokens: rest } as TokenDocument);
}

/** Whether a token at `left` is at the JSON Pointer `path`, or around it. */
const holds = (left: readonly string[], path: string) =>
  left.some((each) => each === path || each.startsWith(`${path}/`) || path.startsWith(`${each}/`));

/**
 * Whether `error`, found in `design`, is there only since the tokens at `left` were taken out: an alias
 * of one of them, or margins that now count with the default's.
 */
export function causedBy(error: SchemaError, design: unknown, left: readonly string[]): boolean {
  if (error.code === "pageMargins") return left.some((path) => path.startsWith("/tokens/page"));
  if (error.code !== "aliasMissing") return false;
  let node: unknown = (design as TokenDocument).tokens;
  for (const name of namesIn(error.path) ?? []) node = isPlainObject(node) ? node[name] : undefined;
  const value = isPlainObject(node) ? node.$value : undefined;
  return (
    typeof value === "string" && holds(left, `/tokens/${value.slice(1, -1).replaceAll(".", "/")}`)
  );
}
