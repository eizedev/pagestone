// A line items block as HTML: the lines of an invoice as a table, printed in chunks like any table
// (table/print.ts), then the net total, the tax of each rate and the total as its last rows. The
// amounts come from amounts.ts, exact; this file only shows them.
import { trimDecimal, type Decimal } from "../../decimal/decimal.ts";
import { markup, type Html } from "../../html/html.ts";
import { currencyDigits, MAX_DIGITS, type NumberFormatSpec } from "../../locale/format.ts";
import type { LineItemsBlock } from "../../schema/types.ts";
import type { BlockContext } from "../context.ts";
import { BLOCK_LIMITS, BlockError } from "../limits.ts";
import { textNeed, widestNeed, type ColumnNeed, type MeasuredText } from "../table/measure.ts";
import { printTable, td } from "../table/print.ts";
import { formatOf } from "../values.ts";
import { amountsOf, type Amounts } from "./amounts.ts";

type Labels = LineItemsBlock["labels"];

/**
 * A function that shows a decimal with all its digits, and at least `least`: a quantity of 1.5
 * shows as 1.5, a unit price of 0.0125 EUR as €0.0125, never rounded to what the currency shows.
 */
function exactFormat(context: BlockContext, spec: NumberFormatSpec, least: number, path: string) {
  const formats = new Map<number, (value: Decimal) => string>();
  return (value: Decimal): string => {
    const digits = Math.min(Math.max(value.scale, least), MAX_DIGITS);
    let show = formats.get(digits);
    if (show === undefined) {
      show = formatOf(context.locale, { ...spec, digits }, path);
      formats.set(digits, show);
    }
    return show(value);
  };
}

/** The words a block with taxed lines needs, or a BlockError naming the labels. */
function taxLabels(labels: Labels): { taxRate: string; net: string; tax: string } {
  const { taxRate, net, tax } = labels;
  if (taxRate === undefined || net === undefined || tax === undefined) {
    throw new BlockError(
      "block-value",
      "Lines with a tax rate need the labels taxRate, net and tax.",
      "/labels",
    );
  }
  return { taxRate, net, tax };
}

/** A last row: its label across every column but the amount's, and the amount. */
function sumRow(label: string, amount: string, span: number, kind: string): Html {
  return markup`<tr class="ps-lineitems-${kind}"><td class="ps-number" colspan="${span}">${label}</td><td class="ps-number">${amount}</td></tr>`;
}

/** How the block shows each kind of number, and the currency's digits amounts round to. */
interface Shown {
  readonly digits: number;
  /** An amount, in the currency's own digits. */
  readonly amount: (value: Decimal) => string;
  /** A unit price, with all its digits, at least the currency's. */
  readonly price: (value: Decimal) => string;
  readonly quantity: (value: Decimal) => string;
  readonly rate: (value: Decimal) => string;
}

function shownIn(context: BlockContext, currency: string): Shown {
  const money: NumberFormatSpec = { style: "currency", currency };
  // an unknown currency fails here, at its field, before any amount is computed
  const amount = formatOf(context.locale, money, "/currency");
  const digits = currencyDigits(currency);
  const percent = exactFormat(context, { style: "percent" }, 0, "/items");
  return {
    digits,
    amount,
    price: exactFormat(context, money, digits, "/currency"),
    quantity: exactFormat(context, {}, 0, "/items"),
    rate: (value) => percent(trimDecimal(value)),
  };
}

/** The text of each line's cells; the tax rate only when a line is taxed. */
function lineCells(block: LineItemsBlock, amounts: Amounts, shown: Shown, taxed: boolean) {
  return amounts.lines.map((line, i) => {
    const unit = block.items[i]?.unit;
    const count = shown.quantity(line.quantity);
    const rate = line.taxRate === undefined ? "" : shown.rate(line.taxRate);
    return [
      block.items[i]?.description ?? "",
      unit === undefined ? count : `${count} ${unit}`,
      shown.price(line.unitPrice),
      ...(taxed ? [rate] : []),
      shown.amount(line.amount),
    ];
  });
}

/** The label of one rate's tax: `text` with the rate for {rate} and the net amount taxed for {net}. */
function taxLabel(text: string, { rate, base }: Amounts["taxes"][number], shown: Shown): string {
  return text
    .replaceAll("{rate}", () => shown.rate(rate))
    .replaceAll("{net}", () => shown.amount(base));
}

/** The rows after the lines: with taxes the net total and each rate's tax, then the total. */
function sumRows(block: LineItemsBlock, amounts: Amounts, shown: Shown, span: number): Html[] {
  const total = sumRow(block.labels.total, shown.amount(amounts.total), span, "total");
  if (amounts.taxes.length === 0) return [total];
  const words = taxLabels(block.labels);
  if (amounts.taxes.length > 1 && !words.tax.includes("{rate}")) {
    // without the rate, the tax rows of several rates would carry the same label
    throw new BlockError(
      "block-value",
      "The label tax needs {rate} where the lines have more than one tax rate.",
      "/labels/tax",
    );
  }
  const taxes = amounts.taxes.map((tax) =>
    sumRow(taxLabel(words.tax, tax, shown), shown.amount(tax.tax), span, "tax"),
  );
  return [sumRow(words.net, shown.amount(amounts.net), span, "net"), ...taxes, total];
}

/**
 * What each column needs, as a table measures it (table/measure.ts): the headings in bold, the
 * description wrapping between its words, the numbers on one line in tabular figures. The amount's
 * column also holds the sums, the net and each tax; the total comes on top, in the size it prints in.
 */
function columnNeeds(
  headings: readonly string[],
  cells: readonly (readonly string[])[],
  sums: readonly MeasuredText[],
): ColumnNeed[] {
  const last = headings.length - 1;
  return headings.map((heading, column) => {
    const numeric = column > 0;
    const texts = cells.map((row) => row[column] ?? "");
    return widestNeed([
      textNeed({ text: heading, bold: true, tabular: false, wraps: true }),
      ...texts.map((text) => textNeed({ text, bold: false, tabular: numeric, wraps: !numeric })),
      ...(column === last ? sums.map(textNeed) : []),
    ]);
  });
}

export function renderLineItems(block: LineItemsBlock, context: BlockContext): Html {
  const shown = shownIn(context, block.currency);
  const amounts = amountsOf(block.items, shown.digits);
  const taxed = amounts.taxes.length > 0;
  const { labels } = block;
  const headings = [
    labels.description,
    labels.quantity,
    labels.unitPrice,
    ...(taxed ? [taxLabels(labels).taxRate] : []),
    labels.amount,
  ];
  const cells = lineCells(block, amounts, shown, taxed);
  const amountStyle = { tabular: true, wraps: false };
  const sums: MeasuredText[] = [amounts.net, ...amounts.taxes.map(({ tax }) => tax)].map((sum) => ({
    text: shown.amount(sum),
    bold: false,
    ...amountStyle,
  }));
  const room = context.room;
  const scale =
    room?.lineItemsTotalSize === undefined ? 1 : room.lineItemsTotalSize / room.textSize;
  const total = { text: shown.amount(amounts.total), bold: true, ...amountStyle };
  const needs = columnNeeds(headings, cells, sums);
  const needsWith = (total: MeasuredText) =>
    needs.with(-1, widestNeed([...needs.slice(-1), textNeed(total)]));
  const header = headings.map((heading, i) =>
    i === 0 ? markup`<th>${heading}</th>` : markup`<th class="ps-number">${heading}</th>`,
  );
  const table = printTable(
    {
      widths: needsWith({ ...total, scale }),
      // in smaller text, the total prints in the size of the other rows (table/fit.ts)
      ...(scale === 1 ? {} : { smallWidths: needsWith(total) }),
      header: [markup`<tr>${header}</tr>`],
      rowCount: cells.length,
      rows: (start, stop) =>
        cells
          .slice(start, stop)
          .map((row) => markup`<tr>${row.map((text, i) => td(text, i > 0))}</tr>`),
      end: sumRows(block, amounts, shown, headings.length - 1),
    },
    { ...BLOCK_LIMITS, ...context.limits },
    context,
  );
  return markup`<div class="ps-lineitems">${table}</div>`;
}
