// A table block as HTML: the rows a block selects, in its columns and formats, printed in chunks
// (print.ts).
import type { Cell, Table } from "../../data/table.ts";
import { markup, type Html } from "../../html/html.ts";
import type { TableBlock } from "../../schema/types.ts";
import { dataOf, type BlockContext } from "../context.ts";
import { BLOCK_LIMITS, BlockError } from "../limits.ts";
import { columnFormat, type ColumnFormat } from "./cells.ts";
import { columnWidth, printTable, td, widest } from "./print.ts";
import { selectRows, type Selection } from "./rows.ts";
import { totals, type Sums } from "./total.ts";

type TableTotal = NonNullable<TableBlock["total"]>;

interface Column {
  label: string;
  format: ColumnFormat;
  /** Holds numbers only, so it aligns right. */
  numeric: boolean;
  width: number;
}

function columnsOf(
  block: TableBlock,
  table: Table,
  shown: Selection,
  context: BlockContext,
): Column[] {
  return shown.columns.map((index, position) => {
    const given = block.columns?.[position];
    const format = columnFormat(given, position, context.locale);
    const label = given?.label ?? table.columns[index] ?? "";
    let numeric = true;
    let width = label.length;
    for (const row of shown.rows) {
      const cell = row[index] ?? null;
      if (cell !== null && typeof cell !== "number") numeric = false;
      // the width is measured on the raw value: formatting every cell twice costs more than it tells
      if (!widest(width)) width = Math.max(width, rawLength(cell));
    }
    return { label, format, numeric, width: columnWidth(width) };
  });
}

/** About as many characters as the value shows: a date as its ISO form. */
function rawLength(cell: Cell): number {
  if (cell === null) return 0;
  return typeof cell === "object" ? (cell.kind === "date" ? 10 : 16) : String(cell).length;
}

/** The header row, the same in every chunk. */
function header(columns: readonly Column[]): Html {
  const cells = columns.map(({ numeric, label }) =>
    numeric ? markup`<th class="ps-number">${label}</th>` : markup`<th>${label}</th>`,
  );
  return markup`<tr>${cells}</tr>`;
}

function row(cells: readonly string[], columns: readonly Column[]): Html[] {
  return cells.map((text, i) => td(text, columns[i]?.numeric === true));
}

function totalRow(total: TableTotal, sums: Sums, columns: readonly Column[]): Html {
  // the label stands in the first column that is not added up; with none, the row has no label
  const at = columns.findIndex((_, i) => !sums.has(i));
  const cells = columns.map((column, i) => {
    const sum = sums.get(i);
    return sum === undefined ? (i === at ? total.label : "") : column.format.total(sum);
  });
  // the label is text, so its cell aligns left also in a column of numbers
  const tds = row(cells, columns).map((cell, i) =>
    i === at ? markup`<td>${total.label}</td>` : cell,
  );
  return markup`<tr class="ps-table-total">${tds}</tr>`;
}

/** The body rows from `start` to before `end`. */
function bodyRows(shown: Selection, columns: readonly Column[], start: number, end: number) {
  return shown.rows.slice(start, end).map((cells) => {
    const texts = shown.columns.map(
      (index, i) => columns[i]?.format.cell(cells[index] ?? null) ?? "",
    );
    return markup`<tr>${row(texts, columns)}</tr>`;
  });
}

export function renderTable(block: TableBlock, context: BlockContext): Html {
  const table = dataOf(block, context);
  const limits = { ...BLOCK_LIMITS, ...context.limits };
  const shown = selectRows(block, table, context.locale);
  if (shown.rows.length > limits.tableRows) {
    const message = `Shows more than ${String(limits.tableRows)} rows, the most a table prints. Set a limit or send fewer rows.`;
    // the limit is the field to change where the block sets one; without it, the block is
    throw new BlockError("block-too-large", message, block.limit === undefined ? "" : "/limit");
  }
  const columns = columnsOf(block, table, shown, context);
  return printTable(
    {
      widths: columns.map((column) => column.width),
      header: [header(columns)],
      rowCount: shown.rows.length,
      rows: (start, end) => bodyRows(shown, columns, start, end),
      end: block.total && [totalRow(block.total, totals(block, table, shown), columns)],
    },
    limits,
    context.budget,
  );
}
