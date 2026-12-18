// What a block needs beside its own fields: the resolved locale, the request's data sets, the
// report's print budget, the operator's logo, and the diagrams and charts drawn before the blocks.
import type { BudgetCounter } from "../budget.ts";
import type { ChartPlacement } from "./chart.ts";
import type { BlockRoom } from "./room.ts";
import type { Table } from "../data/table.ts";
import type { ResolvedLocale } from "../locale/resolve.ts";
import type { DiagramBlock, Picture } from "../schema/types.ts";
import { BlockError, type BlockLimits } from "./limits.ts";

export interface BlockContext {
  /** The locale every number, date and text order in the block follows (locale/resolve.ts). */
  readonly locale: ResolvedLocale;
  /**
   * The data set of a name, as the request's readers made it, or undefined. A Map's `get` fits;
   * a plain object would also answer names such as `constructor`.
   */
  readonly data: (name: string) => Table | undefined;
  /** Limits to use instead of the defaults in BLOCK_LIMITS. */
  readonly limits?: Partial<BlockLimits>;
  /**
   * The report's print budget (budget.ts), which every block counts what it prints against.
   * renderDocument always gives one; a block rendered on its own without it counts nothing.
   */
  readonly budget?: BudgetCounter;
  /**
   * The operator's logo (branding setting `logo`, read by brandingLogo in logo.ts), which a cover
   * shows when it sends no logo of its own.
   */
  readonly logo?: Picture;
  /**
   * The image of a diagram block, drawn before the blocks render (templates/document.ts): drawing
   * takes a browser and time, rendering a block neither. Undefined for a block that was not drawn.
   */
  readonly diagram?: (block: DiagramBlock) => string | undefined;
  /**
   * The design and the ids of the document's charts (templates/document.ts). Without it, a chart
   * takes the default design and an id that is unique only on a page of one chart.
   */
  readonly charts?: ChartPlacement;
  /**
   * The width the block prints in (templates/page-room.ts): the page's, or its column's in a
   * columns block. Without it, the text width of an A4 page with the default margins.
   */
  readonly room?: BlockRoom;
  /**
   * Where a block reports what it printed differently from what the report asked for, such as
   * columns stacked because a block did not fit (blocks/columns.ts). The warnings of #330 connect
   * here; without it, nothing is reported.
   */
  readonly warn?: (warning: BlockWarning) => void;
}

/** What a block printed differently from what the report asked for, and where. */
export interface BlockWarning {
  /** What happened: a columns block stacked its columns, because a block did not fit its column. */
  readonly code: "columns-stacked";
  /** The place of the first block that did not fit, from the columns block, such as `/columns/1/blocks/0`. */
  readonly path: string;
  /** How many columns the block asked for. */
  readonly columns: number;
  /** The most equally wide columns every block of it fits, at least 1: the hint "use 2". */
  readonly fitting: number;
  /** Whether its columns, as asked, would fit on the page turned: the hint "or landscape". */
  readonly landscape: boolean;
}

/** The data set a block names in its `data` field, or a BlockError at that field. */
export function dataOf(block: { readonly data: string }, context: BlockContext): Table {
  const table = context.data(block.data);
  if (table === undefined) {
    throw new BlockError(
      "block-data-missing",
      "Names a data set the request does not have.",
      "/data",
    );
  }
  return table;
}
