// The render request the capacity measurement sends (scripts/capacity.ts): a report at the print
// budget's defaults, a table of 20,000 printed cells over about 100 pages. Run alone, it writes the
// request as JSON to standard output.
import { PRINT_BUDGET } from "../src/engine/budget.ts";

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

if (import.meta.main) process.stdout.write(JSON.stringify(budgetRequest()));
