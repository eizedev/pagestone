// The key figure block: one value, optionally against a target.
import { blockType, object } from "../build.ts";
import { decimal, label, numberFormat } from "./values.ts";

export const kpi = object(
  "A key figure: a value with its label and, optionally, its target and the deviation from it.",
  {
    type: blockType("kpi"),
    label: label("What the value is, such as Uptime."),
    value: decimal("The value."),
    format: numberFormat,
    target: object(
      "The value it is measured against. The block shows the target and the deviation from it.",
      {
        value: decimal("The target value."),
        label: label(
          "The word printed before the target, in the report's language, such as Target.",
        ),
        better: {
          description:
            "Whether a value above the target is better (`higher`, the default) or below it (`lower`).",
          enum: ["higher", "lower"],
        },
      },
      ["value", "label"],
    ),
  },
  ["type", "label", "value"],
);
