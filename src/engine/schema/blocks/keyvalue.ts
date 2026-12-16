// The key-value block: labels with their values, such as an invoice's number, date and customer.
import { blockType, object } from "../build.ts";
import { LIMITS } from "../limits.ts";
import { dateFormat, label, numberFormat } from "./values.ts";

const pair = object(
  "A label and its value.",
  {
    label: label("What the value is, such as Invoice number."),
    value: {
      description:
        "The value. Text prints as it is, a number in the locale of numbers. With `number`, text is read as an exact decimal; with `date`, as a date such as 2026-12-31 or a date and time such as 2026-12-31T14:30.",
      anyOf: [{ type: "string", maxLength: LIMITS.title }, { type: "number" }],
    },
    number: numberFormat,
    date: dateFormat,
  },
  ["label", "value"],
);

// an interface, so the package's type declarations name the pair where a key-value block and a
// cover use it, instead of spelling it out again: TypeScript prints an alias of a typeof in full
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the name is the point
export interface KeyValuePairSchema extends Readonly<typeof pair> {}
export const keyValuePair: KeyValuePairSchema = pair;

export const keyvalue = object(
  "Labels with their values, one pair to a line.",
  {
    type: blockType("keyvalue"),
    items: {
      type: "array",
      description: `The pairs, in order, at most ${String(LIMITS.keyValues)}.`,
      minItems: 1,
      maxItems: LIMITS.keyValues,
      items: keyValuePair,
    },
  },
  ["type", "items"],
);
