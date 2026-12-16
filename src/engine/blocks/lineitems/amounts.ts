// The amounts of an invoice's lines, computed as exact decimals (decimal/decimal.ts). Each line's
// amount is its quantity times its unit price, rounded to the currency's digits half away from
// zero; the net total adds the rounded amounts. The tax of each rate is that rate of the net amount
// of its lines, rounded the same way, and the total adds the net total and the rounded taxes. So
// every amount printed adds up digit for digit to the amounts printed under it. This is how EN 16931,
// the European e-invoice standard, computes VAT: once per rate, on the sum of its lines.
import {
  addDecimal,
  compareDecimal,
  multiplyDecimal,
  roundDecimal,
  type Decimal,
} from "../../decimal/decimal.ts";
import type { LineItem } from "../../schema/types.ts";
import { BlockError } from "../limits.ts";
import { decimalValue } from "../values.ts";

const ZERO: Decimal = { units: 0n, scale: 0 };
const HUNDRED: Decimal = { units: 100n, scale: 0 };

/** One line, read and computed. */
interface Line {
  readonly quantity: Decimal;
  readonly unitPrice: Decimal;
  readonly taxRate: Decimal | undefined;
  /** The quantity times the unit price, rounded to the currency's digits. */
  readonly amount: Decimal;
}

/** The tax of one rate: the net amount of its lines, and that rate of it, rounded. */
interface Tax {
  readonly rate: Decimal;
  readonly base: Decimal;
  readonly tax: Decimal;
}

export interface Amounts {
  readonly lines: readonly Line[];
  readonly net: Decimal;
  /** One per rate, from the lowest rate to the highest. */
  readonly taxes: readonly Tax[];
  readonly total: Decimal;
}

/** A line's tax rate, a percentage from 0 to 100, or undefined without one. */
function rateOf(item: LineItem, at: string): Decimal | undefined {
  if (item.taxRate === undefined) return undefined;
  const rate = decimalValue(item.taxRate, `${at}/taxRate`);
  if (compareDecimal(rate, ZERO) < 0 || compareDecimal(rate, HUNDRED) > 0) {
    throw new BlockError(
      "block-value",
      "A tax rate is a percentage from 0 to 100.",
      `${at}/taxRate`,
    );
  }
  return rate;
}

/** `rate` percent of `value`, exactly: the rate's scale grows by two. */
const percentOf = (value: Decimal, rate: Decimal): Decimal =>
  multiplyDecimal(value, { units: rate.units, scale: rate.scale + 2 });

/** The lines' amounts and totals, rounded to `digits`, the currency's fraction digits. */
export function amountsOf(items: readonly LineItem[], digits: number): Amounts {
  const lines = items.map((item, i): Line => {
    const at = `/items/${String(i)}`;
    const quantity = decimalValue(item.quantity, `${at}/quantity`);
    const unitPrice = decimalValue(item.unitPrice, `${at}/unitPrice`);
    const amount = roundDecimal(multiplyDecimal(quantity, unitPrice), digits);
    return { quantity, unitPrice, taxRate: rateOf(item, at), amount };
  });
  const net = lines.reduce((sum, line) => addDecimal(sum, line.amount), ZERO);
  // the net amount of each rate; 19 and 19.0 are one rate
  const bases: { rate: Decimal; base: Decimal }[] = [];
  for (const { taxRate, amount } of lines) {
    if (taxRate === undefined) continue;
    const group = bases.find(({ rate }) => compareDecimal(rate, taxRate) === 0);
    if (group === undefined) bases.push({ rate: taxRate, base: amount });
    else group.base = addDecimal(group.base, amount);
  }
  const taxes = bases
    .toSorted((a, b) => compareDecimal(a.rate, b.rate))
    .map(({ rate, base }) => ({ rate, base, tax: roundDecimal(percentOf(base, rate), digits) }));
  const total = taxes.reduce((sum, { tax }) => addDecimal(sum, tax), net);
  return { lines, net, taxes, total };
}
