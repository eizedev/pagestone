// Lengths in SVG and its CSS, in CSS pixels: the size of the image (size.ts), the length of a
// stroke and the entries of a dash array (length.ts, dashes.ts) read them the same way.

/** CSS pixels per unit of a length. Percentages and font-relative units have no size alone. */
const PX_PER_UNIT: Readonly<Record<string, number>> = {
  "": 1,
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
};

/**
 * A number as SVG and CSS write one, with a sign and an exponent: `-1.5e3`. Its digits can be read
 * in one way only: `\d+\.?\d*` could split a long number anywhere, and trying every split takes
 * time with the square of its length.
 */
export const NUMBER = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/gi;
// trimmed first: with white space allowed at the end as well, a long run of it could be split anywhere
const LENGTH = new RegExp(`^(${NUMBER.source})\\s*([a-z]*)$`, "i");

/**
 * A length in CSS pixels, with its sign, or NaN for text that is not a length with a size of its
 * own, such as `5%`, `1em` or `auto`.
 */
export function lengthInPixels(text: string): number {
  const match = LENGTH.exec(text.trim());
  const unit = match?.[2]?.toLowerCase() ?? "%";
  return Object.hasOwn(PX_PER_UNIT, unit)
    ? Number(match?.[1]) * (PX_PER_UNIT[unit] ?? Number.NaN)
    : Number.NaN;
}
