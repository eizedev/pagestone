// The line items block: the lines of an invoice with their amounts, the net total, the tax for each
// rate and the total. Every amount is an exact decimal (blocks/lineitems/).
import { blockType, object, text } from "../build.ts";
import { LIMITS } from "../limits.ts";
import { decimal, label } from "./values.ts";

const item = object(
  "One line: what was supplied, how much of it, and at what price.",
  {
    description: { ...text("What was supplied.", LIMITS.title), minLength: 1 },
    quantity: decimal('How many, such as 3 or "1.5".'),
    unit: label("The unit of the quantity, such as h or pcs. Printed after it."),
    unitPrice: decimal('The price of one unit, without tax, such as "120.00".'),
    taxRate: decimal(
      'The tax rate in percent, such as 19 or "7.7". Without it, the line is not taxed.',
    ),
  },
  ["description", "quantity", "unitPrice"],
);

const labels = object(
  "The words the block prints, in the report's language.",
  {
    description: label("The heading of the descriptions, such as Description."),
    quantity: label("The heading of the quantities, such as Quantity."),
    unitPrice: label("The heading of the unit prices, such as Unit price."),
    taxRate: label("The heading of the tax rates, such as VAT. Needed when a line has one."),
    amount: label("The heading of the amounts, such as Amount."),
    net: label("The label of the net total, such as Net. Needed when a line has a tax rate."),
    tax: label(
      "The label of the tax of one rate; {rate} stands for the rate and {net} for the net amount it applies to, such as VAT {rate} on {net}. Needed when a line has a tax rate, with {rate} when the lines have several.",
    ),
    total: label("The label of the total, such as Total."),
  },
  ["description", "quantity", "unitPrice", "amount", "total"],
);

export const lineitems = object(
  "The lines of an invoice. The engine computes each line's amount, the net total, the tax of each rate and the total, as exact decimals.",
  {
    type: blockType("lineitems"),
    currency: {
      type: "string",
      description:
        "The ISO 4217 code of every amount, such as EUR. Amounts round to its digits, such as 2 for EUR.",
      pattern: "^[A-Z]{3}$",
    },
    labels,
    items: {
      type: "array",
      description: `The lines, in order, at most ${String(LIMITS.lineItems)}.`,
      minItems: 1,
      maxItems: LIMITS.lineItems,
      items: item,
    },
  },
  ["type", "currency", "labels", "items"],
);
