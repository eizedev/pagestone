// Design tokens as CSS: the name of each custom property and the CSS text of each value. Templates
// read the tokens only through these properties; the generated constants use the same text.
import type { ColorValue, DimensionValue, ResolvedToken, TokenGroup } from "./dtcg.ts";
import { resolveTokens } from "./dtcg.ts";

/** The prefix of every custom property. Token names are public interface (docs/versioning.md). */
export const CSS_PREFIX = "--ps-";

/** The custom property of a token: `color.text.muted` is `--ps-color-text-muted`. */
export function cssName(path: readonly string[]): string {
  return CSS_PREFIX + path.join("-");
}

// generic families are keywords in CSS and stay unquoted; every other family name is quoted
const GENERIC_FAMILIES = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-serif",
  "ui-sans-serif",
  "ui-monospace",
  "ui-rounded",
  "math",
]);

function finite(value: number): number {
  if (!Number.isFinite(value)) throw new Error(`${String(value)} is not a finite number`);
  return value;
}

function hexByte(unit: number): string {
  return Math.round(Math.min(1, Math.max(0, finite(unit))) * 255)
    .toString(16)
    .padStart(2, "0");
}

function colorCss({ components, alpha }: ColorValue): string {
  const opacity = alpha === undefined || alpha >= 1 ? "" : hexByte(alpha);
  return `#${components.map(hexByte).join("")}${opacity}`;
}

function dimensionCss({ value, unit }: DimensionValue): string {
  return `${String(finite(value))}${unit}`;
}

function familyCss(name: string): string {
  return GENERIC_FAMILIES.has(name) ? name : JSON.stringify(name);
}

/**
 * The CSS text of a token's value.
 *
 * This is the one place where a token value becomes CSS text. The values here come from our own
 * TypeScript source and are trusted. Before a design from outside reaches this function, the token
 * schema of #11 checks each value against its type (colour, length with unit, font name), so that
 * text such as `</style>`, `url(` or `;}` never reaches CSS; that check plugs in at resolveTokens's
 * input, and this function then sees typed values only.
 */
export function cssValue(token: ResolvedToken): string {
  const { type, value } = token;
  switch (type) {
    case "color":
      return colorCss(value as ColorValue);
    case "dimension":
      return dimensionCss(value as DimensionValue);
    case "fontFamily":
      return (typeof value === "string" ? [value] : (value as readonly string[]))
        .map(familyCss)
        .join(", ");
    case "fontWeight":
    case "number":
      if (typeof value !== "number") throw new Error(`${token.path.join(".")} is not a number`);
      return String(finite(value));
  }
}

/**
 * A stylesheet that declares every token of the tree as a custom property on `:root`. An alias
 * stays a `var()` of its target, so a design that changes the target changes the alias too. Two
 * tokens with the same custom property throw.
 */
export function tokensToCss(tree: TokenGroup): string {
  const names = new Set<string>();
  const lines = resolveTokens(tree).map((token) => {
    // `a.b-c` and `a-b.c` would both become `--ps-a-b-c`
    const name = cssName(token.path);
    if (names.has(name)) throw new Error(`Two tokens become ${name}`);
    names.add(name);
    const value = token.aliasOf === undefined ? cssValue(token) : `var(${cssName(token.aliasOf)})`;
    return `  ${name}: ${value};`;
  });
  return `:root {\n${lines.join("\n")}\n}\n`;
}
