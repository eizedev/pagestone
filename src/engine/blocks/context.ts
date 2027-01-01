// What a block needs beside its own fields: the resolved locale, the request's data sets, the
// report's print budget, the operator's logo, and the diagrams and charts drawn before the blocks.
import type { BrandingError } from "../branding.ts";
import type { BudgetCounter } from "../budget.ts";
import type { ChartLimits } from "../charts/limits.ts";
import type { ChartPlacement } from "./chart.ts";
import type { BlockRoom } from "./room.ts";
import type { Table } from "../data/table.ts";
import type { ResolvedLocale } from "../locale/resolve.ts";
import type { DiagramBlock, Logo } from "../schema/types.ts";
import type { TextLimits } from "../text/limits.ts";
import type { FilledValues } from "../values/fill.ts";
import type { Warn } from "../warnings.ts";
import { BlockError, type BlockLimits } from "./limits.ts";

/**
 * Whether the tables of a render may print in parts. Parts print more cells and pages than the table
 * as a whole, so a render that goes over a limit with them runs again without (render.ts).
 */
export interface TableParts {
  /** The limit the parts took the report over, so every table prints as a whole. */
  readonly over?: string;
  /** Called by each table that prints in parts. */
  readonly printed: () => void;
  /** What `work` gives for `block`, made once for both renders: the measured columns of a table. */
  readonly once: <T>(block: object, work: () => T) => T;
}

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
  /** Limits of a text block to use instead of the defaults in TEXT_LIMITS. */
  readonly textLimits?: Partial<TextLimits>;
  /** The report's named values, which a text block takes after it is sanitised (values/fill.ts). */
  readonly values?: FilledValues;
  /** Limits of a chart to use instead of the defaults in CHART_LIMITS. */
  readonly chartLimits?: Partial<ChartLimits>;
  /**
   * The report's print budget (budget.ts), which every block counts what it prints against.
   * renderDocument always gives one; a block rendered on its own without it counts nothing.
   */
  readonly budget?: BudgetCounter;
  /**
   * The operator's logo (branding setting `logo`, read by brandingLogo in logo.ts), which a cover
   * shows when it sends no logo of its own.
   */
  readonly logo?: Logo;
  /** Why the operator's logo cannot be used: what such a cover then fails with. */
  readonly brokenLogo?: BrandingError;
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
  /** Whether tables may print in parts (table/fit.ts), and what learns that one did. Without it, they may. */
  readonly parts?: TableParts;
  /**
   * What takes the block's warnings, each with its path into the block: what prints, but looks
   * poor (warnings.ts). Without it, a block warns nobody.
   */
  readonly warn?: Warn;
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
