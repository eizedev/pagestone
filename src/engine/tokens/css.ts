// Design tokens as CSS: the name of each custom property and the CSS text of each value. Templates
// read the tokens only through these properties; the generated constants use the same text.
import type { ResolvedToken, TokenGroup } from "./dtcg.ts";
import { resolveTokens } from "./dtcg.ts";
import type { ColorValue, DimensionValue, FontFamilyValue } from "./values.ts";
import { DIMENSION_UNITS, FONT_NAME_PATTERN, valueFits, type DimensionUnit } from "./values.ts";

/** The prefix of every custom property. Token names are public interface (docs/versioning.md). */
const CSS_PREFIX = "--ps-";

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

// the text dimensionCss writes: every digit of the number, in exponent form for a tiny one
const DIMENSION = new RegExp(`^(-?\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?)(${DIMENSION_UNITS.join("|")})$`);

/** The length in the CSS text of a dimension token, as dimensionCss writes it, or undefined. */
export function readDimension(text: unknown): DimensionValue | undefined {
  const match = typeof text === "string" ? DIMENSION.exec(text) : null;
  return match ? { value: Number(match[1]), unit: match[2] as DimensionUnit } : undefined;
}

const FONT_NAME = new RegExp(FONT_NAME_PATTERN, "u");

function familyCss(name: unknown): string {
  // the token schema allows only such names; this keeps any other text out of the stylesheet
  if (typeof name !== "string" || !FONT_NAME.test(name))
    throw new Error("A font name is text of letters, digits, spaces, `_`, `.` and `-`");
  return GENERIC_FAMILIES.has(name) ? name : JSON.stringify(name);
}

/**
 * The CSS text of a token's value: the one place where a token value becomes CSS text. It writes
 * only values of the shapes the value schemas (values.ts) allow, built from numbers, units from a
 * fixed list and checked font names; token names and alias paths pass a fixed pattern. So no
 * other text from a design reaches CSS. A
 * design from outside passes the token schema and check.ts before it gets here; a value that does
 * not fit its type throws.
 * @internal exported for the design tokens' source and generator
 */
export function cssValue(token: ResolvedToken): string {
  const { type, value } = token;
  if (!valueFits(type, value)) throw new Error(`${token.path.join(".")} is not a ${type}`);
  switch (type) {
    case "color":
      return colorCss(value as ColorValue);
    case "dimension":
      return dimensionCss(value as DimensionValue);
    case "fontFamily": {
      const names = value as FontFamilyValue;
      return (typeof names === "string" ? [names] : names).map(familyCss).join(", ");
    }
    case "fontWeight":
    case "number":
      return String(finite(value as number));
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

/** Design tokens as a nested object of CSS text: the shape of the generated constants. */
export interface CssValues {
  [name: string]: string | CssValues;
}

/**
 * The tokens of the tree as CSS text, nested by their paths, over a copy of `base`: a token of the
 * tree takes the place of the base's at its path, as the template's design does in the stylesheet.
 * Throws for a token inside a token.
 */
export function cssValues(tree: TokenGroup, base: CssValues = {}): CssValues {
  const result = structuredClone(base);
  for (const token of resolveTokens(tree)) {
    let group = result;
    for (const name of token.path.slice(0, -1)) {
      const next = (group[name] ??= {});
      if (typeof next === "string") throw new Error(`${token.path.join(".")} is inside a token`);
      group = next;
    }
    group[token.path.at(-1) ?? ""] = cssValue(token);
  }
  return result;
}
