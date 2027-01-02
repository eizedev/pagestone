// A key figure block as HTML: the label, the value and, with a target, a line that reads from left to
// right: the target, whether it is met, and by how much the value is off. The deviation is computed
// exactly (decimal/decimal.ts), so 99.95 against 99.9 shows +0.05, never +0.04999999. Whether the
// target is met shows as a check or a cross (blocks.css), so it reads in black and white too, and in
// the colour of both. The deviation's sign says only the direction, which means a miss only with
// `better`.
import { compareDecimal, subtractDecimal, type Decimal } from "../decimal/decimal.ts";
import { markup, type Html } from "../html/html.ts";
import type { KpiBlock } from "../schema/types.ts";
import type { BlockContext } from "./context.ts";
import { decimalValue, formatOf } from "./values.ts";

/** Whether `value` meets `target`, when higher or lower values are better. */
function meets(value: Decimal, target: Decimal, better: "higher" | "lower"): boolean {
  const order = compareDecimal(value, target);
  return better === "higher" ? order >= 0 : order <= 0;
}

/**
 * The format of the deviation: the value's, but a percentage's without its unit. 99.93% against
 * 99.9% is 0.03 percentage points more, which "+0.03%" would not say.
 */
const deviationFormat = (format: KpiBlock["number"]): KpiBlock["number"] =>
  format?.style === "percent" ? { ...format, style: "decimal" } : format;

/**
 * `difference`, which is not zero, as it prints: with its sign, in the value's format. A deviation
 * that would round to zero gets the digits that show it, so a cross never stands before 0.00.
 */
function deviationText(
  difference: Decimal,
  number: KpiBlock["number"],
  locale: BlockContext["locale"],
): string {
  const format = deviationFormat(number);
  const zero: Decimal = { units: 0n, scale: 0 };
  const showsZero = (spec: KpiBlock["number"]) => {
    const show = formatOf(locale, spec, "/number");
    return show(difference) === show(zero);
  };
  let shown = format;
  // it has no more fraction digits than its scale, so the loop ends at a digit that is no zero
  for (let digits = 1; digits <= difference.scale && showsZero(shown); digits += 1)
    shown = { ...format, digits };
  return formatOf(locale, shown, "/number", { signed: true })(difference);
}

export function renderKpi(block: KpiBlock, context: BlockContext): Html {
  const show = formatOf(context.locale, block.number, "/number");
  const value = decimalValue(block.value, "/value");
  const head = markup`<div class="ps-kpi-label">${block.label}</div><div class="ps-kpi-value">${show(value)}</div>`;
  if (block.target === undefined) return markup`<div class="ps-kpi">${head}</div>`;
  const target = decimalValue(block.target.value, "/target/value");
  const state = meets(value, target, block.target.better ?? "higher") ? "met" : "missed";
  const difference = subtractDecimal(value, target);
  // on the target there is no deviation to name: the check says it all
  const deviation =
    difference.units === 0n ? "" : deviationText(difference, block.number, context.locale);
  const line = markup`<div class="ps-kpi-status"><span class="ps-kpi-target">${block.target.label} ${show(target)}</span> <span class="ps-kpi-deviation"><span class="ps-kpi-mark"></span>${deviation}</span></div>`;
  return markup`<div class="ps-kpi ps-kpi-${state}">${head}${line}</div>`;
}
