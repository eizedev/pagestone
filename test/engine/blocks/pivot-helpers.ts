// The data and the view the pivot block's tests share, and how they render it.
import assert from "node:assert/strict";
import {
  jsonReader,
  PivotViewError,
  renderBlock,
  resolveLocale,
  type BlockContext,
  type LocaleSettings,
  type PivotBlock,
  type Table,
} from "../../../src/engine/index.ts";

export const SALES = [
  { region: "North", product: "Alpha", sold: "2026-01-05", units: 1200, price: 1.5 },
  { region: "North", product: "Beta", sold: "2026-02-14", units: 7, price: 2.25 },
  { region: "South", product: "Alpha", sold: "2026-02-20", units: 1, price: 10 },
  { region: "South", product: null, sold: "2026-01-02", units: 4, price: 0.1 },
];
export const sales = jsonReader.read(JSON.stringify(SALES), { types: { sold: "date" } });

export const BY_MONTH = {
  rows: ["Region"],
  cols: ["Month"],
  derived: [{ name: "Month", field: "Sold", by: "yearMonth" }],
  values: [{ field: "units", agg: "sum" }],
};

export function render(
  block: Omit<PivotBlock, "type" | "data">,
  locale: LocaleSettings = { tag: "en-GB" },
  table: Table = sales,
  given: Partial<BlockContext> = {},
) {
  const context: BlockContext = {
    locale: resolveLocale(locale),
    data: (name) => new Map([["sales", table]]).get(name),
    ...given,
  };
  return renderBlock({ type: "pivot", data: "sales", ...block }, context);
}

/** The PivotViewError `run` throws. */
export function viewError(run: () => unknown): PivotViewError {
  try {
    run();
  } catch (error) {
    if (error instanceof PivotViewError) return error;
    throw error;
  }
  assert.fail("no PivotViewError");
}
