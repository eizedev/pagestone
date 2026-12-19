// A data set as pivotkit-core reads it: columnar, so no name from the data becomes an object key,
// with the type of each column set from the values the reader gave. pivotkit never guesses a type
// here: a text that looks like a date stays text, as the reader left it (declare the column a date
// in the reader's types to group it by month). A date reaches pivotkit as an ISO text without an
// offset, which pivotkit reads as the wall clock it is; the reader already turned each instant into
// the wall clock of the request's time zone, so the data is encoded in that zone.
import { encode, type Encoded, type Limits } from "pivotkit-core";
import type { Cell, Table, WallTime } from "../../data/table.ts";
import { nameColumns } from "../../problem-names.ts";
import { BlockError } from "../limits.ts";

type PivotType = "string" | "number" | "boolean" | "date";

/** A wall clock as ISO text without an offset: 2026-01-05, or 2026-01-05T08:30:00.000. */
function isoText(time: WallTime): string {
  const iso = new Date(time.ms).toISOString();
  return time.kind === "date" ? iso.slice(0, 10) : iso.slice(0, 23);
}

function kindOf(cell: Cell): PivotType | null {
  if (cell === null) return null;
  if (typeof cell === "object") return "date";
  return typeof cell === "string" ? "string" : (typeof cell as "number" | "boolean");
}

/** The type of a column: the one kind its values have, text when they mix, none when all are empty. */
function typeOf(table: Table, index: number): PivotType | null {
  let type: PivotType | null = null;
  for (const row of table.rows) {
    const kind = kindOf(row[index] ?? null);
    if (kind === null || kind === type) continue;
    if (type !== null) return "string";
    type = kind;
  }
  return type;
}

/** A value of a column of `type` as pivotkit reads it; in a text column every value is text. */
function valueOf(cell: Cell, type: PivotType | null): unknown {
  if (cell === null) return null;
  if (typeof cell === "object") return isoText(cell);
  return type === "string" ? String(cell) : cell;
}

/**
 * The data set encoded for pivotkit-core, in the request's time zone. A BlockError when two column
 * names differ only in case: pivotkit matches names without case and would read them as one.
 */
export function encodeTable(table: Table, timeZone: string, limits: Partial<Limits>): Encoded {
  const keys = new Map<string, string>();
  for (const name of table.columns) {
    const earlier = keys.get(name.toLowerCase());
    if (earlier !== undefined) {
      const error = new BlockError(
        "block-column-case",
        "The data set has column names that differ only in case, which a pivot reads as one.",
        "/data",
      );
      throw nameColumns(error, earlier, name);
    }
    keys.set(name.toLowerCase(), name);
  }
  const types = table.columns.map((_, index) => typeOf(table, index));
  const data = types.map((type, index) =>
    table.rows.map((row) => valueOf(row[index] ?? null, type)),
  );
  return encode({ columns: [...table.columns], types, data }, { timeZone, limits });
}
