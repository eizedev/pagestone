// A columns block as HTML: its columns side by side in a CSS grid, each with its blocks rendered
// as they would be in a section. A column's width is its share against the others'. When a block
// does not fit its column (fit.ts), the columns stack, each at the full width, and the block
// that did not fit is reported as a warning: a chart is never scaled down to fit (#283), and a table that
// passes that check may still print in smaller text or in parts (table/fit.ts).
import { markup, type Html } from "../html/html.ts";
import type { ColumnsBlock, ContentBlock } from "../schema/types.ts";
import { warning, type RenderWarning } from "../warnings.ts";
import type { BlockContext } from "./context.ts";
import { fitsColumn } from "./fit.ts";
import { BlockError } from "./limits.ts";
import { columnWidths, DEFAULT_ROOM, type BlockRoom } from "./room.ts";

/** Renders one content block in `context`; render.ts passes its own, with the block's place in front of errors. */
export type RenderContent = (block: ContentBlock, place: string, context: BlockContext) => Html;

/** A column's share, 1 to 12, checked here: it is the one value written into the style. */
function share(width: number | undefined, at: string): number {
  if (width === undefined) return 1;
  if (!Number.isInteger(width) || width < 1 || width > 12) {
    throw new BlockError("block-value", "The width is not a whole number from 1 to 12.", at);
  }
  return width;
}

/** The share of each column, checked: a wrong width fails before any block of the columns renders. */
const columnShares = (block: ColumnsBlock): number[] =>
  block.columns.map((column, i) => share(column.width, `/columns/${String(i)}/width`));

/** The place of the first block too wide for its column, or undefined when every block fits. */
function tooWide(block: ColumnsBlock, widths: readonly number[], context: BlockContext) {
  for (const [i, column] of block.columns.entries()) {
    const j = column.blocks.findIndex((inner) => !fitsColumn(inner, widths[i] ?? 0, context));
    if (j >= 0) return `/columns/${String(i)}/blocks/${String(j)}`;
  }
  return undefined;
}

/**
 * The warning for `block` stacked at `path` in `room`, with what would fit instead: fewer equally
 * wide columns that hold every one of its blocks, or the page turned for its columns as asked.
 */
function stackedWarning(
  block: ColumnsBlock,
  path: string,
  room: BlockRoom,
  context: BlockContext,
): RenderWarning {
  const count = block.columns.length;
  const all = block.columns.flatMap((column) => column.blocks);
  let fitting = 1;
  for (let n = count - 1; n > 1 && fitting === 1; n -= 1) {
    const [width = 0] = columnWidths(
      room,
      Array.from({ length: n }, () => 1),
    );
    if (all.every((inner) => fitsColumn(inner, width, context))) fitting = n;
  }
  const turned = room.turned;
  const landscape =
    turned !== undefined &&
    tooWide(block, columnWidths({ ...room, width: turned }, columnShares(block)), context) ===
      undefined;
  const instead = [
    ...(fitting > 1 ? [`${String(fitting)} columns would`] : []),
    ...(landscape ? ["a landscape page would"] : []),
  ];
  const message =
    `${String(count)} columns side by side do not fit this block, so they print one below the other` +
    (instead.length > 0 ? `; ${instead.join(", or ")}.` : ".");
  return warning("columns-stacked", message, path);
}

/** How a columns block lays out: the context of each column's blocks, and whether the columns stack. */
export interface ColumnLayout {
  readonly contexts: readonly BlockContext[];
  readonly stacked: boolean;
}

/**
 * The layout of `block` in `context`: each column at its share of the room, or, when a block needs
 * more than its column, every column at the full width, stacked, with the warning
 * `columns-stacked` for the first block that did not fit. Checks the widths first.
 */
export function columnLayout(block: ColumnsBlock, context: BlockContext): ColumnLayout {
  const room = context.room ?? DEFAULT_ROOM;
  const shares = columnShares(block);
  const widths = columnWidths(room, shares);
  const narrow = tooWide(block, widths, context);
  if (narrow !== undefined) context.warn?.(stackedWarning(block, narrow, room, context));
  // a stacked block does not know the room it has on a turned page, where its columns may fit
  const { turned, ...stacked } = room;
  const wide = turned === undefined ? [] : columnWidths({ ...room, width: turned }, shares);
  const contexts = widths.map((width, i) => {
    if (narrow !== undefined) return { ...context, room: stacked };
    const across = wide[i];
    return {
      ...context,
      room: { ...stacked, width, ...(across === undefined ? {} : { turned: across }) },
    };
  });
  return { contexts, stacked: narrow !== undefined };
}

/** The HTML of `block` laid out as `layout` says, each block as `render` gives it. */
export function renderColumns(
  block: ColumnsBlock,
  layout: ColumnLayout,
  render: RenderContent,
): Html {
  const cells = layout.contexts.map((context, i) => {
    const blocks = (block.columns[i]?.blocks ?? []).map((one, j) =>
      render(one, `/columns/${String(i)}/blocks/${String(j)}`, context),
    );
    return markup`<div class="ps-column">${blocks}</div>`;
  });
  if (layout.stacked) return markup`<div class="ps-columns ps-columns-stacked">${cells}</div>`;
  // minmax(0, ...): a column never grows past its share for a long word or a wide table
  const template = columnShares(block)
    .map((width) => `minmax(0, ${String(width)}fr)`)
    .join(" ");
  return markup`<div class="ps-columns" style="grid-template-columns: ${template}">${cells}</div>`;
}
