// The text of a table's cells, by the formats of its columns. Numbers and dates go through the one
// formatter module; text and true or false show as the data holds them; an empty value shows empty.
import type { Cell } from "../../data/table.ts";
import type { Decimal } from "../../decimal/decimal.ts";
import type { ResolvedLocale } from "../../locale/resolve.ts";
import type { TableColumn } from "../../schema/types.ts";
import { dateFormatOf, formatOf } from "../values.ts";

/** Shows a value of one column, and shows the column's total. */
export interface ColumnFormat {
  cell(cell: Cell): string;
  total(sum: Decimal): string;
}

/** The format of the column shown at `position`, from the block's column at that place. */
export function columnFormat(
  column: TableColumn | undefined,
  position: number,
  locale: ResolvedLocale,
): ColumnFormat {
  const at = `/columns/${String(position)}`;
  const number = formatOf(locale, column?.number, `${at}/number`);
  const date = dateFormatOf(locale, column?.date, `${at}/date`);
  return {
    cell(cell) {
      if (cell === null) return "";
      if (typeof cell === "number") return number(cell);
      if (typeof cell === "object") return date(cell);
      return String(cell);
    },
    total: number,
  };
}
