// The heading block.
import { blockType, object, text } from "../build.ts";
import { LIMITS } from "../limits.ts";

export const heading = object(
  "A heading. Level 1 is the largest.",
  {
    type: blockType("heading"),
    text: { ...text("The heading's text.", LIMITS.title), minLength: 1 },
    level: { type: "integer", description: "1, 2 or 3. Default 1.", minimum: 1, maximum: 3 },
  },
  ["type", "text"],
);
