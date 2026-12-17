// The invoice the line items block's tests share, and how they render it.
import {
  renderBlock,
  resolveLocale,
  type BlockContext,
  type LineItemsBlock,
} from "../../../src/engine/index.ts";

const context: BlockContext = { locale: resolveLocale({ tag: "en-GB" }), data: () => undefined };

export const render = (block: LineItemsBlock, given: Partial<BlockContext> = {}) =>
  renderBlock(block, { ...context, ...given });

/** The words of an invoice without tax, and with it. */
export const PLAIN = {
  description: "Description",
  quantity: "Quantity",
  unitPrice: "Unit price",
  amount: "Amount",
  total: "Total",
};
export const LABELS = { ...PLAIN, taxRate: "VAT", net: "Net", tax: "VAT {rate}" };

export const invoice = (
  items: LineItemsBlock["items"],
  currency = "EUR",
  labels: LineItemsBlock["labels"] = LABELS,
): LineItemsBlock => ({ type: "lineitems", currency, labels, items });
