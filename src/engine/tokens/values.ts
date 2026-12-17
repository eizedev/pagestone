// The values of design tokens as JSON Schemas: the one place that says what a colour, a length, a
// font name or a weight may be. The token schema (src/engine/schema/tokens.ts) is built from them,
// the TypeScript types below follow them (test/engine/schema-types.test.ts compares the two), and
// css.ts writes only values they allow. A value that passes them is typed data, so text such as
// `</style>`, `url(` or `;}` never reaches CSS.
import { LIMITS } from "../schema/limits.ts";

/** The token types Pagestone reads. DTCG has more; a design with another type is refused. */
export const TOKEN_TYPES = ["color", "dimension", "fontFamily", "fontWeight", "number"] as const;
export type TokenType = (typeof TOKEN_TYPES)[number];

/** DTCG allows px and rem; Pagestone adds pt and mm for print (decision 0003). */
export const DIMENSION_UNITS = ["px", "rem", "pt", "mm"] as const;

/** A token or group name: letters, digits, `_` and `-`, so each is a valid part of a CSS name. */
export const NAME_PATTERN = "^[A-Za-z0-9_-]+$";

/**
 * Names an object inherits (`__proto__`, `toString`, ...). They are refused as token names: a tree
 * becomes nested objects, where such a name would reach Object.prototype. Written out, so the
 * published schema does not depend on the Node.js that built it; a test checks it covers
 * Object.prototype.
 */
export const INHERITED_NAMES: readonly string[] = [
  "__defineGetter__",
  "__defineSetter__",
  "__lookupGetter__",
  "__lookupSetter__",
  "__proto__",
  "constructor",
  "hasOwnProperty",
  "isPrototypeOf",
  "propertyIsEnumerable",
  "toLocaleString",
  "toString",
  "valueOf",
];

/**
 * A font name: letters of any script with their combining marks, digits, spaces, `_`, `.` and `-`,
 * starting with a letter or a digit. No quote, bracket, slash,
 * semicolon or `<`, so a name stays a name inside a quoted CSS string and inside a `<style>`.
 */
export const FONT_NAME_PATTERN = "^[\\p{L}\\p{N}][\\p{L}\\p{M}\\p{N} _.-]*$";

/** An alias: the dotted path of another token in braces, such as `{color.accent}`. */
const ALIAS_PATTERN = "^\\{[A-Za-z0-9_-]+(\\.[A-Za-z0-9_-]+)*\\}$";

const unit = { type: "number", minimum: 0, maximum: 1 } as const;

const colorValue = {
  type: "object",
  description:
    'An sRGB colour: `{ "colorSpace": "srgb", "components": [r, g, b] }`, each component from 0 to 1, with an optional `alpha` from 0 to 1.',
  additionalProperties: false,
  required: ["colorSpace", "components"],
  properties: {
    colorSpace: { description: "The colour space: sRGB is the one read.", const: "srgb" },
    components: {
      type: "array",
      description: "Red, green and blue, each from 0 to 1.",
      items: unit,
      minItems: 3,
      maxItems: 3,
    },
    alpha: { ...unit, description: "Opacity from 0 (transparent) to 1 (opaque). Default 1." },
    hex: {
      type: "string",
      description:
        "The same colour as six-digit hex, for people reading the file. A render uses `components`.",
      pattern: "^#[0-9A-Fa-f]{6}$",
    },
  },
} as const;

/** Units in a point, as a fraction, so each bound is a whole number. A rem counts as 16 px. */
const UNITS_PER_POINT: Readonly<Record<DimensionUnit, readonly [number, number]>> = {
  pt: [1, 1],
  mm: [127, 360],
  px: [4, 3],
  rem: [1, 12],
};

/**
 * A length in CSS pixels, 96 to the inch. `(72 * units) / inPoints` is the unit's count to the
 * inch, such as 25.4 for mm or 72 for pt, and 96 divided by it is the factor a chart has always
 * used, to the bit. `points() * 96 / 72` rounds differently, and a chart writes every digit of a
 * font size into its SVG.
 */
export function cssPixels({ value, unit }: DimensionValue): number {
  const [units, inPoints] = UNITS_PER_POINT[unit];
  return value * (96 / ((72 * units) / inPoints));
}

/** A length in points, the unit a printed page is measured in. */
export function points({ value, unit }: DimensionValue): number {
  const [units, inPoints] = UNITS_PER_POINT[unit];
  return (value * inPoints) / units;
}

/** LIMITS.dimension in one unit, rounded down, as the range of a length in that unit. */
const lengthRange = (unit: DimensionUnit) => {
  const [units, points] = UNITS_PER_POINT[unit];
  const most = Math.floor((LIMITS.dimension * units) / points);
  const value = {
    description: `At most ${String(most)} either way.`,
    minimum: -most,
    maximum: most,
  };
  const known = { properties: { unit: { const: unit } }, required: ["unit"] };
  return { if: known, then: { properties: { value } } };
};

const dimensionValue = {
  type: "object",
  description: `A length: a \`value\` and a \`unit\`, one of ${DIMENSION_UNITS.join(", ")}. Its magnitude is at most ${String(LIMITS.dimension)} pt, the largest PDF page side.`,
  additionalProperties: false,
  required: ["value", "unit"],
  properties: {
    value: { type: "number", description: "The number of units." },
    unit: { description: "The unit.", enum: DIMENSION_UNITS },
  },
  allOf: DIMENSION_UNITS.map(lengthRange),
} as const;

const fontName = {
  type: "string",
  description:
    "A font name: letters with their combining marks, digits, spaces, `_`, `.` and `-`, starting with a letter or a digit.",
  minLength: 1,
  maxLength: LIMITS.fontName,
  pattern: FONT_NAME_PATTERN,
} as const;

const fontFamilyValue = {
  description: "A font name, or a list of names from first choice to fallback.",
  anyOf: [fontName, { type: "array", items: fontName, minItems: 1, maxItems: LIMITS.fontNames }],
} as const;

/** The weights of a font, as CSS and DTCG number them. */
export const FONT_WEIGHT = Object.freeze({ minimum: 1, maximum: 1000 });

const fontWeightValue = {
  type: "number",
  description: `A font weight from ${String(FONT_WEIGHT.minimum)} to ${String(FONT_WEIGHT.maximum)}, such as 400 for regular and 700 for bold.`,
  ...FONT_WEIGHT,
} as const;

const numberValue = {
  type: "number",
  description: `A number from ${String(-LIMITS.number)} to ${String(LIMITS.number)}, such as a line height.`,
  minimum: -LIMITS.number,
  maximum: LIMITS.number,
} as const;

export const aliasValue = {
  type: "string",
  description: "The path of another token in braces, such as `{color.accent}`.",
  pattern: ALIAS_PATTERN,
  maxLength: LIMITS.name * LIMITS.tokenDepth + LIMITS.tokenDepth + 2,
} as const;

/** The schema of a value of each token type. */
export const TYPED_VALUES = {
  color: colorValue,
  dimension: dimensionValue,
  fontFamily: fontFamilyValue,
  fontWeight: fontWeightValue,
  number: numberValue,
} as const satisfies Record<TokenType, unknown>;

/** A colour; colorValue is its schema. test/engine/schema-types.test.ts checks they agree. */
export interface ColorValue {
  colorSpace: "srgb";
  components: readonly [number, number, number];
  alpha?: number;
  hex?: string;
}

export type DimensionUnit = (typeof DIMENSION_UNITS)[number];

/** A length; dimensionValue is its schema. */
export interface DimensionValue {
  value: number;
  unit: DimensionUnit;
}

/** One font name, or names from first choice to fallback; fontFamilyValue is its schema. */
export type FontFamilyValue = string | readonly string[];

/**
 * Whether a value has the shape of its token type: an object, a string or a number, and a length
 * one of the units. The schema
 * checks a value against the `$type` written beside it; this checks it against the type it has
 * after a group's `$type` and aliases, which a schema cannot see.
 */
export function valueFits(type: TokenType, value: unknown): boolean {
  switch (type) {
    case "color":
      return typeof value === "object" && value !== null && "colorSpace" in value;
    case "dimension":
      // the unit is written into CSS as it is, so it is checked here as well as in the schema
      return (
        typeof value === "object" &&
        value !== null &&
        "unit" in value &&
        (DIMENSION_UNITS as readonly unknown[]).includes(value.unit)
      );
    case "fontFamily":
      return typeof value === "string" || Array.isArray(value);
    case "fontWeight":
    case "number":
      return typeof value === "number";
  }
}
