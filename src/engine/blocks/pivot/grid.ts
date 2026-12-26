// pivotkit-core's grid as a printed table (table/print.ts): the header rows with their merged cells,
// the body rows with their subtotals and totals. pivotkit merges a row label over the rows of its
// group; a printed cell never spans rows (print.ts), so the label stands in the first row of its
// group and again in the first row of each chunk, where a new page may start. Conditional formats
// (colour scales and data bars) do not print: the colours are the view's, not the design's.
import { formatter, type Formatter, type Grid, type GridCell } from "pivotkit-core";
import { markup, type Html } from "../../html/html.ts";
import type { ResolvedLocale } from "../../locale/resolve.ts";
import { checkTexts, type BlockLimits } from "../limits.ts";
import { NO_NEED, textNeed, widestNeed, type ColumnNeed } from "../table/measure.ts";
import type { PrintedTable } from "../table/print.ts";
import { widest } from "../table/widths.ts";

const DATE_FORMATS: readonly string[] = ["date", "datetime", "time"];

/** A cell as it prints: its text, how many columns it spans, and how it aligns and weighs. */
interface Printed {
  readonly text: string;
  readonly span: number;
  readonly numeric: boolean;
  /** A value that is a date: it may wrap, and a warning tells when it has too little room. */
  readonly date?: boolean;
  /** A subtotal or total in a row that is none, such as the grand total column. */
  readonly total: boolean;
  /** For a cell under a row label: the label, printed at the top of a chunk. */
  readonly carry?: string;
}

interface Row {
  readonly total: 0 | 1 | 2;
  readonly cells: readonly Printed[];
}

/**
 * The text of each value column: numbers in the numbers locale and dates in the dates locale,
 * through pivotkit's format of the column, so a number prints as pivotkit shows it.
 */
function valueFormats(grid: Grid, locale: ResolvedLocale): Formatter[] {
  return grid.formats.map((format) =>
    formatter(format, {
      locale: DATE_FORMATS.includes(format) ? locale.dates : locale.numbers,
    }),
  );
}

function textOf(cell: GridCell, formats: readonly Formatter[]): string {
  if (cell.kind !== "value") return cell.text;
  if (cell.value === null) return "";
  const format = formats[cell.valueIndex ?? -1];
  return format === undefined ? cell.text : format(cell.value);
}

const span = (count: number | undefined): number => Math.max(1, Math.trunc(count ?? 1));

function printed(cell: GridCell, formats: readonly Formatter[], totalRow: boolean): Printed {
  return {
    text: textOf(cell, formats),
    span: span(cell.colSpan),
    // a heading over one column of numbers aligns with them; one over several stays left
    numeric:
      cell.kind === "value"
        ? cell.valueType === "number"
        : cell.kind === "colHeader" && span(cell.colSpan) === 1,
    date: cell.kind === "value" && cell.valueType === "date",
    total: !totalRow && cell.total > 0,
  };
}

/**
 * The cells of a body row. A cell pivotkit leaves out is under a merged cell: one to its left in the
 * same row, which spans it, or one above, whose label it carries. `labels` holds the last label of
 * each column, from the rows before.
 */
function bodyRow(
  cells: readonly (GridCell | null)[],
  formats: readonly Formatter[],
  total: 0 | 1 | 2,
  labels: (string | undefined)[],
): Printed[] {
  const out: Printed[] = [];
  let spanned = 0;
  cells.forEach((cell, c) => {
    if (cell !== null) {
      out.push(printed(cell, formats, total > 0));
      spanned = span(cell.colSpan) - 1;
      if (cell.kind === "rowHeader") labels[c] = cell.text;
    } else if (spanned > 0) {
      spanned -= 1;
    } else {
      out.push({ text: "", span: 1, numeric: false, total: false, carry: labels[c] ?? "" });
    }
  });
  return out;
}

function bodyRows(grid: Grid, formats: readonly Formatter[]): Row[] {
  const labels: (string | undefined)[] = [];
  return grid.rows.slice(grid.headerRows).map((cells, r) => {
    const total = grid.bodyRows[r]?.total ?? 0;
    return { total, cells: bodyRow(cells, formats, total, labels) };
  });
}

function attributes(cell: Printed, rowSpan = 1): Html {
  const classes = [cell.numeric ? "ps-number" : "", cell.total ? "ps-pivot-total" : ""]
    .filter(Boolean)
    .join(" ");
  return markup`${classes ? markup` class="${classes}"` : ""}${cell.span > 1 ? markup` colspan="${cell.span}"` : ""}${rowSpan > 1 ? markup` rowspan="${rowSpan}"` : ""}`;
}

/** The header rows: inside one chunk's thead a cell may span rows as pivotkit merges it. */
function headerRows(grid: Grid, formats: readonly Formatter[]): Html[] {
  return grid.rows.slice(0, grid.headerRows).map((cells) => {
    const ths = cells.flatMap((cell) =>
      cell === null
        ? []
        : [
            markup`<th${attributes(printed(cell, formats, false), span(cell.rowSpan))}>${cell.text}</th>`,
          ],
    );
    return markup`<tr>${ths}</tr>`;
  });
}

function rowHtml(row: Row, first: boolean): Html {
  const tds = row.cells.map(
    (cell) => markup`<td${attributes(cell)}>${first ? (cell.carry ?? cell.text) : cell.text}</td>`,
  );
  if (row.total === 2) return markup`<tr class="ps-table-total">${tds}</tr>`;
  if (row.total === 1) return markup`<tr class="ps-pivot-subtotal">${tds}</tr>`;
  return markup`<tr>${tds}</tr>`;
}

/**
 * What each column needs (table/measure.ts), as its cells that span no other column. A pivot's
 * columns are mostly figures and its headers bold, which a count of characters misjudges: thirteen
 * months of "2026-01" broke on a landscape page (#447). Twelve such headers fit on one line there;
 * beyond that, some break at the hyphen and some not, by fractions of a point (#560). A number never wraps; a label may wrap
 * between its words. The columns of one value under the column field, such as twelve months of a
 * sum, need as much as the widest of them, so that their numbers have the same room whatever their
 * headers' figures.
 */
function widths(grid: Grid, rows: readonly Row[]): ColumnNeed[] {
  const needs: ColumnNeed[] = Array.from({ length: grid.columnCount }, () => NO_NEED);
  const measure = (c: number, text: string, bold: boolean, numeric: boolean, date = false) => {
    const before = needs[c] ?? NO_NEED;
    if (!numeric && !date && widest(before)) return;
    const need = textNeed({ text, bold, tabular: numeric, wraps: !numeric });
    needs[c] = widestNeed([before, date ? { ...need, whole: need.most } : need]);
  };
  for (const cells of grid.rows.slice(0, grid.headerRows)) {
    cells.forEach((cell, c) => {
      if (cell !== null && span(cell.colSpan) === 1) measure(c, cell.text, true, false);
    });
  }
  for (const row of rows) {
    let c = 0;
    for (const cell of row.cells) {
      const bold = row.total > 0 || cell.total;
      if (cell.span === 1) measure(c, cell.text, bold, cell.numeric, cell.date);
      c += cell.span;
    }
  }
  return evenValueColumns(grid, needs);
}

/**
 * The needs with the columns of each value, its totals apart, as wide as the widest of them. Each
 * keeps its own `whole`: only the column of a long number is too narrow for it.
 */
function evenValueColumns(grid: Grid, needs: readonly ColumnNeed[]): ColumnNeed[] {
  const widest = new Map<number, ColumnNeed>();
  const valueOf = (c: number) => {
    const column = grid.dataColumns[c - grid.rowHeaderColumns];
    return column === undefined || column.total !== 0 ? undefined : column.valueIndex;
  };
  needs.forEach((need, c) => {
    const value = valueOf(c);
    if (value !== undefined) widest.set(value, widestNeed([widest.get(value) ?? need, need]));
  });
  return needs.map((need, c) => {
    const value = valueOf(c);
    const shared = value === undefined ? undefined : widest.get(value);
    return shared === undefined ? need : { ...shared, whole: need.whole };
  });
}

/** The texts of the body rows, without the labels a chunk carries on from the one before. */
function* textsOf(rows: readonly Row[]) {
  for (const { cells } of rows) for (const { text } of cells) yield text;
}

/** The grid as a table to print within `limits`, its value cells in the report's locale. */
export function printedGrid(grid: Grid, locale: ResolvedLocale, limits: BlockLimits): PrintedTable {
  const formats = valueFormats(grid, locale);
  const rows = bodyRows(grid, formats);
  checkTexts(textsOf(rows), limits);
  return {
    widths: widths(grid, rows),
    header: headerRows(grid, formats),
    rowCount: rows.length,
    rows: (start, end) => rows.slice(start, end).map((row, i) => rowHtml(row, i === 0)),
  };
}
