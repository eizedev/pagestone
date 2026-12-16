// What a block needs beside its own fields: the resolved locale and the request's data sets.
import type { Table } from "../data/table.ts";
import type { ResolvedLocale } from "../locale/resolve.ts";
import type { BlockLimits } from "./limits.ts";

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
}
