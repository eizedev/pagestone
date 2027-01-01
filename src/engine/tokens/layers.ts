// Two designs over the default one: the operator's (the setting design.file) and the one of a report.
// The report's tokens win, token by token, and everything that reads a design, the stylesheet, the
// charts, the diagrams and the room of a page, gets one design with both in it.
import type { TokenDocument } from "../schema/types.ts";
import { cssName } from "./css.ts";
import { resolveTokens, type ResolvedToken, type TokenGroup } from "./dtcg.ts";

const dotted = (path: readonly string[]) => path.join(".");

/** The paths of the groups `tokens` stand in, such as `color` and `color.text`. */
const groupsOf = (tokens: readonly ResolvedToken[]): ReadonlySet<string> =>
  new Set(tokens.flatMap(({ path }) => path.slice(1).map((_, i) => dotted(path.slice(0, i + 1)))));

/**
 * The tokens of `under` that stand beside those of `over`: not the ones it sets, and none it leaves no
 * place for, such as a token where it has a group, or one that becomes the same CSS property.
 */
function besides(under: readonly ResolvedToken[], over: readonly ResolvedToken[]): ResolvedToken[] {
  const properties = new Set(over.map(({ path }) => cssName(path)));
  const tokens = new Set(over.map(({ path }) => dotted(path)));
  const groups = groupsOf(over);
  return under.filter(
    ({ path }) =>
      !properties.has(cssName(path)) &&
      !groups.has(dotted(path)) &&
      !path.some((_, i) => tokens.has(dotted(path.slice(0, i)))),
  );
}

/** Puts a token into the tree at its path. */
function place(tree: TokenGroup, path: readonly string[], token: TokenGroup[string]): void {
  let group = tree;
  for (const name of path.slice(0, -1)) group = (group[name] ??= {}) as TokenGroup;
  group[path.at(-1) ?? ""] = token;
}

/** A token of two layered designs as it prints. */
export interface PrintedToken extends ResolvedToken {
  /**
   * The token of the upper design that gives it its value: itself, or the one an alias of the lower
   * design leads to. Undefined where the lower design alone says it.
   */
  readonly from?: readonly string[];
}

/** The tokens of `over` in the place of those of `under`, as `layered` lays them, each resolved. */
export function printedTokens(
  under: readonly ResolvedToken[],
  over: readonly ResolvedToken[],
): PrintedToken[] {
  const all = [...besides(under, over), ...over];
  const named = new Map(all.map((token) => [dotted(token.path), token]));
  const own = new Set(over);
  const sourceOf = (token: ResolvedToken): ResolvedToken | undefined => {
    let at = token;
    while (!own.has(at)) {
      const target = at.aliasOf && named.get(dotted(at.aliasOf));
      if (target?.type !== token.type) return undefined;
      at = target;
    }
    return at;
  };
  return all.map((token) => {
    const source = sourceOf(token);
    return source === undefined ? token : { ...token, value: source.value, from: source.path };
  });
}

/**
 * The design with the tokens of `over` in the place of those of `under`. Both passed the token
 * checks. An alias of `under` follows a target `over` changes, as it follows one in its own design,
 * and keeps its own value where the target is gone or of another type.
 */
export function layered(
  under: TokenDocument | undefined,
  over: TokenDocument | undefined,
): TokenDocument | undefined {
  if (under === undefined || over === undefined) return over ?? under;
  const own = resolveTokens(over.tokens);
  const all = [...besides(resolveTokens(under.tokens), own), ...own];
  const types = new Map(all.map(({ path, type }) => [dotted(path), type]));
  const tokens: TokenGroup = {};
  for (const { path, type, value, aliasOf } of all) {
    const target = aliasOf && dotted(aliasOf);
    const follows = target !== undefined && types.get(target) === type;
    place(tokens, path, { $type: type, $value: follows ? `{${target}}` : value });
  }
  return { schemaVersion: over.schemaVersion, tokens };
}
