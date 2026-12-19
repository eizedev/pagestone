// The render requests the capacity measurement sends (scripts/capacity.ts): a report at the print
// budget's defaults, a table of 20,000 printed cells over 88 pages, and reports of heatmaps
// at the limit of one chart. Run alone, it writes the table's request as JSON to standard output.
import { PRINT_BUDGET } from "../src/engine/budget.ts";
import { CHART_LIMITS } from "../src/engine/charts/limits.ts";

/** Columns of the table; its rows fill the budget's printed cells with the header row. */
const COLUMNS = ["service", "region", "month", "requests", "errors", "p95"];

/**
 * A render request whose table prints `PRINT_BUDGET.printedCells` cells, its header included, or
 * `times` as many.
 */
export function budgetRequest(times = 1): object {
  const rows = Math.floor((times * PRINT_BUDGET.printedCells) / COLUMNS.length) - 1;
  const lines = [COLUMNS.join(",")];
  for (let row = 0; row < rows; row += 1) {
    const month = String((row % 12) + 1).padStart(2, "0");
    lines.push(
      `Service ${String(row % 97)},Region ${String(row % 7)},2026-${month},${String((row * 37) % 100_000)},${String(row % 13)},${String(row % 900)}`,
    );
  }
  return {
    schemaVersion: 1,
    report: {
      schemaVersion: 1,
      title: "Capacity measurement",
      sections: [{ blocks: [{ type: "table", data: "requests" }] }],
    },
    data: [{ name: "requests", format: "csv", content: lines.join("\n") }],
  };
}

/**
 * A render request of `charts` heatmaps, each a square of `values` cells, by default the limit of
 * one chart, with labels asked for, which print only where every one fits. One at the limit fills
 * `PRINT_BUDGET.chartValues`; more need it raised.
 */
export function chartRequest(charts = 1, values = CHART_LIMITS.values): object {
  const side = Math.floor(Math.sqrt(values));
  const lines = ["x,y,value"];
  for (let cell = 0; cell < side * side; cell += 1) {
    lines.push(
      `C${String(cell % side)},R${String(Math.floor(cell / side))},${String((cell * 37) % 1000)}`,
    );
  }
  const block = {
    type: "chart",
    chart: "heatmap",
    data: "cells",
    x: "x",
    y: "y",
    value: "value",
    labels: true,
  };
  return {
    schemaVersion: 1,
    report: {
      schemaVersion: 1,
      title: "Capacity measurement",
      sections: [{ blocks: Array.from({ length: charts }, () => block) }],
    },
    data: [
      {
        name: "cells",
        format: "csv",
        types: [{ column: "value", type: "number" }],
        content: lines.join("\n"),
      },
    ],
  };
}

if (import.meta.main) process.stdout.write(JSON.stringify(budgetRequest()));
