// A columns block as HTML: its columns side by side in a CSS grid, each with its blocks rendered
// as they would be in a section. A column's width is its share against the others'.
import { markup, type Html } from "../html/html.ts";
import type { ColumnsBlock, ContentBlock } from "../schema/types.ts";
import { BlockError } from "./limits.ts";

/** Renders one content block; render.ts passes its own, with the block's place in front of errors. */
export type RenderContent = (block: ContentBlock, place: string) => Html;

/** A column's share, 1 to 12, checked here: it is the one value written into the style. */
function share(width: number | undefined, at: string): number {
  if (width === undefined) return 1;
  if (!Number.isInteger(width) || width < 1 || width > 12) {
    throw new BlockError("block-value", "The width is not a whole number from 1 to 12.", at);
  }
  return width;
}

/** The share of each column, checked: a wrong width fails before any block of the columns renders. */
export const columnShares = (block: ColumnsBlock): number[] =>
  block.columns.map((column, i) => share(column.width, `/columns/${String(i)}/width`));

export function renderColumns(block: ColumnsBlock, render: RenderContent): Html {
  const shares = columnShares(block);
  // minmax(0, ...): a column never grows past its share for a long word or a wide table
  const template = shares.map((width) => `minmax(0, ${String(width)}fr)`).join(" ");
  const cells = block.columns.map((column, i) => {
    const blocks = column.blocks.map((inner, j) =>
      render(inner, `/columns/${String(i)}/blocks/${String(j)}`),
    );
    return markup`<div class="ps-column">${blocks}</div>`;
  });
  return markup`<div class="ps-columns" style="grid-template-columns: ${template}">${cells}</div>`;
}
