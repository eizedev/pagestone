// The data sets, the context and the blocks the chart block tests share.
import {
  renderBlock,
  resolveLocale,
  type Block,
  type BlockContext,
  type Table,
} from "../../../src/engine/index.ts";
import type { ChartBlock } from "../../../src/engine/schema/types.ts";

export const QUARTERS: Table = {
  columns: ["quarter", "opened", "closed", "note"],
  rows: [
    ["Q1", 120, 110, "a"],
    ["Q2", 98, 102, "b"],
    ["Q3", 143, null, "c"],
  ],
};
export const ONE_ROW: Table = { columns: ["uptime"], rows: [[99.95]] };
export const CELLS: Table = {
  columns: ["day", "team", "n"],
  rows: [
    ["Mon", "Alpha", 3],
    ["Tue", "Alpha", 5],
    ["Mon", "Beta", 1],
  ],
};
export const DATES: Table = {
  columns: ["month", "value"],
  rows: [
    [{ kind: "date", ms: Date.UTC(2026, 10, 1) }, 4],
    [{ kind: "date", ms: Date.UTC(2026, 11, 1) }, 6],
  ],
};
const SETS = new Map([
  ["quarters", QUARTERS],
  ["one", ONE_ROW],
  ["cells", CELLS],
  ["dates", DATES],
]);
export const context: BlockContext = {
  locale: resolveLocale({ tag: "en-GB" }),
  data: (name) => SETS.get(name),
};
export const render = (block: Block) => renderBlock(block, context);
export const bar = (change: Partial<ChartBlock> = {}): ChartBlock => ({
  type: "chart",
  chart: "bar",
  data: "quarters",
  category: "quarter",
  series: [{ column: "opened", label: "Opened" }, { column: "closed" }],
  ...change,
});

/** The text of the chart's SVG, in order. */
export const texts = (html: string) =>
  [...html.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(([, text]) => text);
