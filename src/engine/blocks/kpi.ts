// A key figure block as HTML: the label, the value and, with a target, the target and the
// deviation from it. The deviation is computed exactly (decimal/decimal.ts), so 99.95 against 99.9
// shows +0.05, never +0.04999999. Whether the target is met shows twice: in colour, as the triangle
// before the deviation that points its way, and without colour, as a check or a cross after it
// (blocks.css), so it reads in black and white too. The deviation's sign and the triangle say only
// the direction, which means a miss only with `better`.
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

export function renderKpi(block: KpiBlock, context: BlockContext): Html {
  const show = formatOf(context.locale, block.number, "/number");
  const value = decimalValue(block.value, "/value");
  const head = markup`<div class="ps-kpi-label">${block.label}</div><div class="ps-kpi-value">${show(value)}</div>`;
  if (block.target === undefined) return markup`<div class="ps-kpi">${head}</div>`;
  const target = decimalValue(block.target.value, "/target/value");
  const state = meets(value, target, block.target.better ?? "higher") ? "met" : "missed";
  const difference = subtractDecimal(value, target);
  // a deviation that rounds to zero keeps its sign, so it says what the mark says; only an exact
  // zero has none
  const exact = difference.units === 0n;
  const showDeviation = formatOf(context.locale, deviationFormat(block.number), "/number", {
    signed: !exact,
  });
  const deviation = showDeviation(difference);
  // an exact zero has no direction, so no triangle
  const arrow = exact
    ? ""
    : markup`<span class="ps-kpi-arrow ps-kpi-${difference.units > 0n ? "up" : "down"}"></span>`;
  const line = markup`<div class="ps-kpi-status"><span class="ps-kpi-deviation">${arrow}${deviation}<span class="ps-kpi-mark"></span></span> <span class="ps-kpi-target">${block.target.label} ${show(target)}</span></div>`;
  return markup`<div class="ps-kpi ps-kpi-${state}">${head}${line}</div>`;
}
