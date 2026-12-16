// The address block: a postal address, line by line.
import { blockType, object, text } from "../build.ts";
import { LIMITS } from "../limits.ts";
import { label } from "./values.ts";

export const address = object(
  "A postal address, line by line, such as the recipient of an invoice.",
  {
    type: blockType("address"),
    label: label("A word printed above the address, such as Bill to. Default: none."),
    lines: {
      type: "array",
      description: `The lines of the address, in order, at most ${String(LIMITS.addressLines)}. An empty line between two lines leaves a gap.`,
      minItems: 1,
      maxItems: LIMITS.addressLines,
      items: text("One line of the address.", LIMITS.title),
    },
  },
  ["type", "lines"],
);
