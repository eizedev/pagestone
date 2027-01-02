// The part of the Design Tokens Format Module (DTCG 2025.10) that Pagestone reads, and the walk
// that turns a token tree into a flat list with every alias resolved. Decision 0003 says why the
// units go beyond DTCG's px and rem; docs/concepts/design-tokens.md describes the format.
//
// The value types come from the value schemas in values.ts. A design file from outside (an
// operator's or a caller's) is untrusted: the token schema checks it, and check.ts runs the checks
// a schema cannot (aliases, inherited types), before it reaches this walk or css.ts.
import type { ColorValue, DimensionUnit, DimensionValue, TokenType } from "./values.ts";
import { INHERITED_NAMES, NAME_PATTERN } from "./values.ts";

/** A value, or a string such as `{color.accent}` that refers to another token (an alias). */
type TokenValue = ColorValue | DimensionValue | string | readonly string[] | number;

interface Token {
  $type?: TokenType;
  $value: TokenValue;
  $description?: string;
  /** DTCG fields Pagestone reads past: the data of other tools and a deprecation. */
  $extensions?: Record<string, unknown>;
  $deprecated?: boolean | string;
}

/**
 * A group of tokens and groups. DTCG lets a group carry `$type` (and `$description`) for the
 * tokens inside, and resolveTokens honours a group's `$type` in a tree read from a file. The type
 * here leaves both out: a string in the index signature would make the type checker read a token
 * named `bold` or `small` as the string method of that name. A tree written in TypeScript gives
 * each token its own `$type`.
 */
export interface TokenGroup {
  [name: string]: Token | TokenGroup | undefined;
}

/** One token of the tree, with its path, its type and its value after every alias is resolved. */
export interface ResolvedToken {
  path: readonly string[];
  type: TokenType;
  value: TokenValue;
  /** The path of the token an alias points to, when the token is an alias. */
  aliasOf?: readonly string[];
}

const ALIAS = /^\{([^{}]+)\}$/;
const NAME = new RegExp(NAME_PATTERN);
const INHERITED = new Set(INHERITED_NAMES);

function isToken(node: unknown): node is Token {
  return typeof node === "object" && node !== null && "$value" in node;
}

function aliasPath(value: Token["$value"]): string[] | undefined {
  if (typeof value !== "string") return undefined;
  return ALIAS.exec(value)?.[1]?.split(".");
}

interface Found {
  token: Token;
  /** The $type of the closest group around the token. */
  groupType: TokenType | undefined;
}

/** Every token of the tree by its dotted path, in the order the tree lists them. */
function collect(group: TokenGroup, path: string[], inherited: TokenType | undefined) {
  const found = new Map<string, Found>();
  const own: unknown = (group as { $type?: unknown }).$type;
  const groupType = typeof own === "string" ? (own as TokenType) : inherited;
  for (const [name, node] of Object.entries(group)) {
    if (name.startsWith("$")) continue;
    // a tree read from a file can hold anything the type does not allow
    const value: unknown = node;
    if (typeof value !== "object" || value === null || node === undefined) {
      throw new Error(`${[...path, name].join(".")} is neither a token nor a group`);
    }
    // DTCG forbids { } and . in a name; Pagestone also keeps it a valid part of a CSS name, and
    // refuses a name an object inherits (__proto__, toString, ...), which would reach
    // Object.prototype where tokens become nested objects
    if (!NAME.test(name) || INHERITED.has(name)) {
      throw new Error(
        `Name ${[...path, name].join(".")} is not allowed: use a-z, 0-9, _ and -, and no name of Object.prototype`,
      );
    }
    if (isToken(node)) found.set([...path, name].join("."), { token: node, groupType });
    else for (const entry of collect(node, [...path, name], groupType)) found.set(...entry);
  }
  return found;
}

/** The aliases of a cycle an error names before it counts the rest. */
const CYCLE_SHOWN = 5;

/** Why a token cannot be resolved; `code` names the kind of problem for an error list. */
export class TokenProblem extends Error {
  readonly code: "aliasMissing" | "aliasCycle" | "typeMissing" | "typeMismatch";
  /** The token where the problem is, as a path. */
  readonly path: readonly string[];
  /** The message without a value of the design: an alias's target can be any text. */
  readonly withheld: string;

  constructor(code: TokenProblem["code"], key: string, message: string, withheld = message) {
    super(message);
    this.code = code;
    this.withheld = withheld;
    this.path = key.split(".");
  }
}

type Resolved = Pick<ResolvedToken, "type" | "value">;

/**
 * Resolves the tokens of one tree, each once, so a long chain of aliases costs no more than the
 * tokens in it. A token's type is its own `$type`, else the closest group's, else that of the
 * token its alias points to.
 */
class Resolver {
  readonly #found: Map<string, Found>;
  readonly #done = new Map<string, Resolved | TokenProblem>();
  readonly #visiting = new Set<string>();

  constructor(found: Map<string, Found>) {
    this.#found = found;
  }

  /** The type and value of the token at `key`, reached from the token `from`. */
  resolve(key: string, from: string): Resolved {
    const cached = this.#done.get(key);
    if (cached instanceof TokenProblem) throw cached;
    if (cached !== undefined) return cached;
    const entry = this.#found.get(key);
    if (entry === undefined) {
      throw new TokenProblem(
        "aliasMissing",
        from,
        `Alias ${from} points to ${key}, which is missing`,
        `Alias ${from} points to a token that is missing`,
      );
    }
    if (this.#visiting.has(key)) {
      const path = [...this.#visiting];
      const hops = [...path.slice(path.indexOf(key)), key];
      // a long cycle is named by its first hops, so the message stays short enough to log
      const shown = hops.length > CYCLE_SHOWN ? [...hops.slice(0, CYCLE_SHOWN), "..."] : hops;
      const cycle = `${shown.join(" -> ")}${hops.length > CYCLE_SHOWN ? ` (${String(hops.length - 1)} aliases)` : ""}`;
      throw new TokenProblem("aliasCycle", key, `Aliases form a cycle: ${cycle}`);
    }
    this.#visiting.add(key);
    try {
      const result = this.#own(key, entry);
      this.#done.set(key, result);
      return result;
    } catch (error) {
      if (error instanceof TokenProblem) this.#done.set(key, error);
      throw error;
    } finally {
      this.#visiting.delete(key);
    }
  }

  #own(key: string, { token, groupType }: Found): Resolved {
    const target = aliasPath(token.$value);
    const own = token.$type ?? groupType;
    if (target === undefined) {
      if (own === undefined)
        throw new TokenProblem("typeMissing", key, `Token ${key} has no $type`);
      return { type: own, value: token.$value };
    }
    const resolved = this.resolve(target.join("."), key);
    if (own !== undefined && own !== resolved.type) {
      const message = `Token ${key} is ${own}, but its alias points to a ${resolved.type}`;
      throw new TokenProblem("typeMismatch", key, message);
    }
    return resolved;
  }
}

/**
 * Every token of the tree, in the order the tree lists them, each resolved or with the problem
 * that keeps it from resolving.
 */
export function resolveEach(tree: TokenGroup): (ResolvedToken | TokenProblem)[] {
  const found = collect(tree, [], undefined);
  const resolver = new Resolver(found);
  return [...found].map(([key, { token }]) => {
    const aliasOf = aliasPath(token.$value);
    try {
      return {
        path: key.split("."),
        ...resolver.resolve(key, key),
        ...(aliasOf === undefined ? {} : { aliasOf }),
      };
    } catch (error) {
      if (error instanceof TokenProblem) return error;
      throw error;
    }
  });
}

/**
 * Every token of the tree, in the order the tree lists them, with every alias resolved. The first
 * problem throws: an alias to a missing token, a cycle of aliases, a token without a type.
 */
export function resolveTokens(tree: TokenGroup): ResolvedToken[] {
  return resolveEach(tree).map((entry) => {
    if (entry instanceof TokenProblem) throw entry;
    return entry;
  });
}

/** An sRGB colour from six-digit hex, for writing a token source by hand. */
export function srgb(hex: string): ColorValue {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (match === null) throw new Error(`${hex} is not a six-digit hex colour`);
  const components = match.slice(1, 4).map((pair) => parseInt(pair, 16) / 255);
  return {
    colorSpace: "srgb",
    components: [components[0] ?? 0, components[1] ?? 0, components[2] ?? 0],
    hex: hex.toLowerCase(),
  };
}

/**
 * A length, for writing a token source by hand: `dimension(9.5, "pt")`.
 * @internal exported for the design tokens' source and generator
 */
export function dimension(value: number, unit: DimensionUnit): DimensionValue {
  return { value, unit };
}
