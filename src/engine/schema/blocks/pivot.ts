// The pivot block: a pivotkit view over a data set. The view's format is pivotkit's
// (https://pivotkit.eize.dev/concepts/views/); pivotkit-core's normalize() checks it when the block
// is rendered (blocks/pivot/view.ts), so this schema asks only for an object.
import { blockType, object, text } from "../build.ts";
import { LIMITS } from "../limits.ts";
import { label } from "./values.ts";

export const pivot = object(
  "A pivot table of a data set, computed by pivotkit-core from a pivotkit view, with its subtotals and totals.",
  {
    type: blockType("pivot"),
    data: { ...text("The name of the data set.", LIMITS.name), minLength: 1 },
    view: {
      type: "object",
      description:
        "A pivotkit view: rows, columns, values, filters and the other parts pivotkit describes at https://pivotkit.eize.dev/concepts/views/. Its names refer to the data set's columns.",
    },
    labels: object(
      "The words the pivot writes itself, in the report's language. Each one left out is pivotkit's, in English or German by the report's language.",
      {
        total: label(
          "The label of a subtotal; {label} stands for the group's label. Default: {label} Total.",
        ),
        grandTotal: label("The label of the grand totals. Default: Grand Total."),
        blank: label("The label of an empty value. Default: (blank)."),
        values: label("The heading over the names of the values. Default: Values."),
        true: label("A true value. Default: Yes."),
        false: label("A false value. Default: No."),
      },
      [],
    ),
  },
  ["type", "data", "view"],
);
