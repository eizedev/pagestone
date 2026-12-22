// A table block as HTML: the rows a block selects, in its columns and formats, printed in chunks
// (print.ts).
import type { Cell, Table } from "../../data/table.ts";
import { markup, type Html } from "../../html/html.ts";
import type { TableBlock } from "../../schema/types.ts";
import { dataOf, type BlockContext } from "../context.ts";
import { BLOCK_LIMITS, overBlock } from "../limits.ts";
import { columnFormat, type ColumnFormat } from "./cells.ts";
import { textNeed, widestNeed, type ColumnNeed } from "./measure.ts";
import { checkCells, printTable, td, widest } from "./print.ts";
import { selectRows, type Selection } from "./rows.ts";
import { totals, type Sums } from "./total.ts";

type TableTotal = NonNullable<TableBlock["total"]>;

interface Column {
  label: string;
  format: ColumnFormat;
  /** Holds numbers only, so it aligns right. */
  numeric: boolean;
  width: ColumnNeed;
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
    let width = textNeed({ text: label, bold: true, tabular: false, wraps: true });
    for (const row of shown.rows) {
      const cell = row[index] ?? null;
      if (cell !== null && typeof cell !== "number") numeric = false;
      // measured as the cell prints, formatted; text only until the column is as wide as a column gets
      if (!isText(cell) || !widest(width)) width = widestNeed([width, cellNeed(cell, format)]);
    }
    return { label, format, numeric, width };
  });
}

/** Whether a cell is plain text, `true` and `false` included: it may wrap between its words. */
const isText = (cell: Cell) => typeof cell === "string" || typeof cell === "boolean";

/** What a cell needs as it prints: a number in tabular figures, and a number or a date on one line. */
function cellNeed(cell: Cell, format: ColumnFormat): ColumnNeed {
  const text = format.cell(cell);
  const tabular = typeof cell === "number";
  return textNeed({ text, bold: false, tabular, wraps: isText(cell) });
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

/** The total row's texts, and the column of its label, or -1 where every column is added up. */
interface TotalCells {
  readonly texts: readonly string[];
  readonly at: number;
}

function totalCells(total: TableTotal, sums: Sums, columns: readonly Column[]): TotalCells {
  // the label stands in the first column that is not added up; with none, the row has no label
  const at = columns.findIndex((_, i) => !sums.has(i));
  const texts = columns.map((column, i) => {
    const sum = sums.get(i);
    return sum === undefined ? (i === at ? total.label : "") : column.format.total(sum);
  });
  return { texts, at };
}

function totalRow({ texts, at }: TotalCells, columns: readonly Column[]): Html {
  // the label is text, so its cell aligns left also in a column of numbers
  const tds = row(texts, columns).map((cell, i) =>
    i === at ? markup`<td>${texts[i] ?? ""}</td>` : cell,
  );
  return markup`<tr class="ps-table-total">${tds}</tr>`;
}

/**
 * What each column needs with the total row, which prints in bold: a sum on one line in tabular
 * figures, the label wrapping between its words.
 */
function withTotal(columns: readonly Column[], total: TotalCells | undefined): ColumnNeed[] {
  return columns.map(({ width }, i) => {
    const text = total?.texts[i] ?? "";
    if (text === "") return width;
    const label = i === total?.at;
    return widestNeed([width, textNeed({ text, bold: true, tabular: !label, wraps: label })]);
  });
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
    const message = `Shows more than ${String(limits.tableRows)} rows, the most a table prints.`;
    // the limit is the field to change where the block sets one; without it, the block is
    const path = block.limit === undefined ? "" : "/limit";
    const ways = ["Set the table's `limit`", "send fewer rows"];
    throw overBlock(message, "tableRows", limits.tableRows, ways, path);
  }
  // before any cell is formatted; the header and the total print too
  checkCells(1 + shown.rows.length + (block.total ? 1 : 0), shown.columns.length, context.budget);
  // the sums first, so a value no sum can take names the total rather than its column
  const sums = block.total && totals(block, table, shown);
  const columns = columnsOf(block, table, shown, context);
  const total = block.total && sums && totalCells(block.total, sums, columns);
  return printTable(
    {
      widths: withTotal(columns, total),
      header: [header(columns)],
      rowCount: shown.rows.length,
      rows: (start, end) => bodyRows(shown, columns, start, end),
      end: total && [totalRow(total, columns)],
    },
    limits,
    context,
  );
}
