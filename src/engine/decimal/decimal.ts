// Exact decimal numbers for amounts, totals and deviations: a whole number of units and a scale,
// so 12.50 is 1250 units at scale 2. A double cannot hold 0.1 exactly, and sums of doubles drift
// (0.1 + 0.2 is 0.30000000000000004); a bigint of units never does. Addition, subtraction,
// multiplication, comparison and one rounding are needed, so this is a few functions over bigint,
// not a dependency. Formatting rounds too: Intl.NumberFormat reads the decimal's text exactly and
// rounds half away from zero. roundDecimal rounds the same way, for an amount that must be rounded
// before it is added up, such as a line of an invoice: the printed lines then add up to the
// printed total.

/** A decimal number: `units` divided by 10 to the power `scale`. */
export interface Decimal {
  readonly units: bigint;
  readonly scale: number;
}

/** The longest decimal a caller may write: digits before and after the mark. */
export const DECIMAL_DIGITS = Object.freeze({ whole: 30, fraction: 20 });

/** A decimal as a caller writes it: an optional minus, digits, and a fraction after a point. */
export const DECIMAL_PATTERN = `^-?[0-9]{1,${String(DECIMAL_DIGITS.whole)}}(\\.[0-9]{1,${String(DECIMAL_DIGITS.fraction)}})?$`;
const DECIMAL = new RegExp(DECIMAL_PATTERN);
// how JavaScript writes a finite number: digits, an optional fraction and an optional exponent
const NUMBER_TEXT = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/;

const TEN = 10n;

function of(units: bigint, scale: number): Decimal {
  return Object.freeze({ units, scale });
}

/** The decimal a caller wrote as text, or undefined when the text is not one (DECIMAL_PATTERN). */
export function parseDecimal(text: string): Decimal | undefined {
  if (!DECIMAL.test(text)) return undefined;
  const [whole = "", fraction = ""] = text.split(".");
  return of(BigInt(whole + fraction), fraction.length);
}

/**
 * The decimal a number stands for: the shortest text that reads back as the same double, as
 * JavaScript writes it. So 0.1 is exactly 0.1, and a number read from data with up to 15
 * significant digits is the decimal that was written. A RangeError for NaN or an infinite number.
 */
export function decimalOfNumber(value: number): Decimal {
  const match = Number.isFinite(value) ? NUMBER_TEXT.exec(String(value)) : null;
  if (match === null) throw new RangeError("Only a finite number is a decimal.");
  const [, sign = "", whole = "", fraction = "", exponent = "0"] = match;
  const shift = Number(exponent);
  const units = BigInt(sign + whole + fraction);
  const scale = fraction.length - shift;
  return scale >= 0 ? of(units, scale) : of(units * TEN ** BigInt(-scale), 0);
}

/** Whether the decimal has no more digits before and after the point than DECIMAL_DIGITS allows. */
export function fitsDecimalDigits(value: Decimal): boolean {
  const magnitude = value.units < 0n ? -value.units : value.units;
  const whole = magnitude / TEN ** BigInt(value.scale);
  return value.scale <= DECIMAL_DIGITS.fraction && whole.toString().length <= DECIMAL_DIGITS.whole;
}

/** Both decimals at the larger of their scales. */
function aligned(a: Decimal, b: Decimal): [bigint, bigint, number] {
  const scale = Math.max(a.scale, b.scale);
  return [
    a.units * TEN ** BigInt(scale - a.scale),
    b.units * TEN ** BigInt(scale - b.scale),
    scale,
  ];
}

export function addDecimal(a: Decimal, b: Decimal): Decimal {
  const [x, y, scale] = aligned(a, b);
  return of(x + y, scale);
}

export function subtractDecimal(a: Decimal, b: Decimal): Decimal {
  const [x, y, scale] = aligned(a, b);
  return of(x - y, scale);
}

export function multiplyDecimal(a: Decimal, b: Decimal): Decimal {
  return of(a.units * b.units, a.scale + b.scale);
}

/**
 * `value` with at most `digits` digits after the point, rounded half away from zero as
 * Intl.NumberFormat rounds what it shows: 0.125 is 0.13 and -0.125 is -0.13 at two digits.
 */
export function roundDecimal(value: Decimal, digits: number): Decimal {
  if (value.scale <= digits) return value;
  const divisor = TEN ** BigInt(value.scale - digits);
  const negative = value.units < 0n;
  const magnitude = negative ? -value.units : value.units;
  // half of the divisor or more rounds up, away from zero
  const rounded = (magnitude + divisor / 2n) / divisor;
  return of(negative ? -rounded : rounded, digits);
}

/** `value` without the zeros at the end of its fraction, so 19.0 is 19. */
export function trimDecimal(value: Decimal): Decimal {
  let { units, scale } = value;
  while (scale > 0 && units % TEN === 0n) {
    units /= TEN;
    scale -= 1;
  }
  return of(units, scale);
}

/** -1, 0 or 1 as `a` is less than, equal to or greater than `b`. */
export function compareDecimal(a: Decimal, b: Decimal): -1 | 0 | 1 {
  const [x, y] = aligned(a, b);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** The decimal written out in full, such as "-12.50": the form Intl.NumberFormat reads exactly. */
export function decimalText(value: Decimal): string {
  const negative = value.units < 0n;
  const digits = (negative ? -value.units : value.units).toString().padStart(value.scale + 1, "0");
  const point = digits.length - value.scale;
  const text = value.scale === 0 ? digits : `${digits.slice(0, point)}.${digits.slice(point)}`;
  return negative ? `-${text}` : text;
}

// temporary: lets the mutation workflow run on this file in its pull request; reverted before the merge
