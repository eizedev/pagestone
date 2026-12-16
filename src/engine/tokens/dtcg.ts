// The part of the Design Tokens Format Module (DTCG 2025.10) that Pagestone reads, and the walk
// that turns a token tree into a flat list with every alias resolved. Decision 0003 says why the
// units go beyond DTCG's px and rem; docs/concepts/design-tokens.md describes the format.
//
// The types here describe the tree a TypeScript source writes. A design file from outside (an
// operator's or a caller's) is untrusted: the token schema of #11 validates and types its values
// before they reach this walk or css.ts.

export type TokenType = "color" | "dimension" | "fontFamily" | "fontWeight" | "number";

/** A colour in sRGB, each component from 0 to 1, as DTCG's colour module writes it. */
export interface ColorValue {
  colorSpace: "srgb";
  components: readonly [number, number, number];
  alpha?: number;
  hex?: string;
}

/** DTCG allows px and rem; Pagestone adds pt and mm for print (decision 0003). */
export type DimensionUnit = "px" | "rem" | "pt" | "mm";

export interface DimensionValue {
  value: number;
  unit: DimensionUnit;
}

/** A value, or a string such as `{color.accent}` that refers to another token (an alias). */
export type TokenValue = ColorValue | DimensionValue | string | readonly string[] | number;

export interface Token {
  $type?: TokenType;
  $value: TokenValue;
  $description?: string;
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
    if (!/^[\w-]+$/.test(name) || name in Object.prototype) {
      throw new Error(
        `Name ${[...path, name].join(".")} is not allowed: use a-z, 0-9, _ and -, and no name of Object.prototype`,
      );
    }
    if (isToken(node)) found.set([...path, name].join("."), { token: node, groupType });
    else for (const entry of collect(node, [...path, name], groupType)) found.set(...entry);
  }
  return found;
}

/**
 * Every token of the tree, in the order the tree lists them. A token's type is its own `$type`,
 * else the closest group's, else that of the token its alias points to. An alias to a missing
 * token, a cycle of aliases and a token without a type throw.
 */
export function resolveTokens(tree: TokenGroup): ResolvedToken[] {
  const found = collect(tree, [], undefined);

  function resolve(key: string, seen: string[]): { type: TokenType; value: TokenValue } {
    const entry = found.get(key);
    if (entry === undefined)
      throw new Error(`Alias ${seen.at(-1) ?? ""} points to ${key}, which is missing`);
    if (seen.includes(key)) throw new Error(`Aliases form a cycle: ${[...seen, key].join(" -> ")}`);
    const target = aliasPath(entry.token.$value);
    const own = entry.token.$type ?? entry.groupType;
    if (target === undefined) {
      if (own === undefined) throw new Error(`Token ${key} has no $type`);
      return { type: own, value: entry.token.$value };
    }
    const resolved = resolve(target.join("."), [...seen, key]);
    if (own !== undefined && own !== resolved.type) {
      throw new Error(`Token ${key} is ${own}, but its alias points to a ${resolved.type}`);
    }
    return resolved;
  }

  return [...found].map(([key, { token }]) => {
    const aliasOf = aliasPath(token.$value);
    return {
      path: key.split("."),
      ...resolve(key, []),
      ...(aliasOf === undefined ? {} : { aliasOf }),
    };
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

/** A length, for writing a token source by hand: `dimension(9.5, "pt")`. */
export function dimension(value: number, unit: DimensionUnit): DimensionValue {
  return { value, unit };
}
