// The columns block: content blocks side by side. A column holds content blocks only, so a columns
// block never nests in another, and a page break or a cover stands only in a section.
import { blockType, object } from "../build.ts";
import { LIMITS } from "../limits.ts";

/**
 * The name of the content block in the report schema's `$defs` (report.ts). A column's blocks
 * refer to it, so a column takes the same blocks as a section, checked by the same rules.
 */
export const CONTENT_BLOCK = "contentBlock";
const CONTENT_BLOCK_REF = `#/$defs/${CONTENT_BLOCK}` as const;

const column = object(
  "One column and its blocks, from top to bottom.",
  {
    width: {
      type: "integer",
      description:
        "Its share of the width, 1 to 12, against the other columns' shares. Default 1: columns of equal width.",
      minimum: 1,
      maximum: 12,
    },
    blocks: {
      type: "array",
      description: `The blocks of the column, at most ${String(LIMITS.blocks)}: any block but columns, pagebreak and cover.`,
      maxItems: LIMITS.blocks,
      items: { $ref: CONTENT_BLOCK_REF },
    },
  },
  ["blocks"],
);

export const columns = object(
  "Columns side by side, each with blocks of its own, such as a sender's and a recipient's address.",
  {
    type: blockType("columns"),
    columns: {
      type: "array",
      description: `The columns, from left to right: at least 2, at most ${String(LIMITS.layoutColumns)}.`,
      minItems: 2,
      maxItems: LIMITS.layoutColumns,
      items: column,
    },
  },
  ["type", "columns"],
);
