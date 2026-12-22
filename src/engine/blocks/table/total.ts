// The total row of a table: for each column it names, the exact sum of the rows shown. The values
// are added as decimals (decimal/decimal.ts), so a column of 0.1 and 0.2 adds up to 0.3.
import { addDecimal, decimalOfNumber, type Decimal } from "../../decimal/decimal.ts";
import type { Cell, Table } from "../../data/table.ts";
import type { TableBlock } from "../../schema/types.ts";
import { nameColumns } from "../../problem-names.ts";
import { BlockError } from "../limits.ts";
import { noNumber } from "../values.ts";
import { columnIndex, type Selection } from "./rows.ts";

/** Sums by the position of their column among the shown columns. */
export type Sums = ReadonlyMap<number, Decimal>;

/** The sum of each shown column the total names, by its position among the shown columns. */
export function totals(block: TableBlock, table: Table, shown: Selection): Sums {
  const sums = new Map<number, Decimal>();
  for (const [i, name] of (block.total?.columns ?? []).entries()) {
    const path = `/total/columns/${String(i)}`;
    const position = shown.columns.indexOf(columnIndex(table, name, path));
    try {
      if (position < 0) {
        throw new BlockError(
          "block-column-missing",
          "The total names a column the table does not show.",
          path,
        );
      }
      // a column named twice is added up once
      if (!sums.has(position))
        sums.set(position, sum(table, shown.rows, shown.columns[position] ?? -1, path));
    } catch (error) {
      throw nameColumns(error, name);
    }
  }
  return sums;
}

/**
 * The sum of the column at `index` over `rows`, the shown rows of `table`. A cell that is no number
 * fails with its row in the data set; a CSV column needs the type number to be added up.
 */
function sum(
  table: Table,
  rows: readonly (readonly Cell[])[],
  index: number,
  path: string,
): Decimal {
  let total: Decimal = { units: 0n, scale: 0 };
  for (const row of rows) {
    const cell = row[index] ?? null;
    if (cell === null) continue;
    if (typeof cell !== "number") {
      const place = String(table.rows.indexOf(row) + 1);
      throw new BlockError("block-value", `Row ${place} ${noNumber(cell, "left out")}`, path);
    }
    // the readers never give NaN or Infinity; code that builds a table may
    if (!Number.isFinite(cell)) {
      throw new BlockError(
        "block-value",
        "Adds up a column that holds values other than finite numbers.",
        path,
      );
    }
    total = addDecimal(total, decimalOfNumber(cell));
  }
  return total;
}
