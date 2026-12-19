// pivotkit-core's grid as a printed table (table/print.ts): the header rows with their merged cells,
// the body rows with their subtotals and totals. pivotkit merges a row label over the rows of its
// group; a printed cell never spans rows (print.ts), so the label stands in the first row of its
// group and again in the first row of each chunk, where a new page may start. Conditional formats
// (colour scales and data bars) do not print: the colours are the view's, not the design's.
import { formatter, type Formatter, type Grid, type GridCell } from "pivotkit-core";
import { markup, type Html } from "../../html/html.ts";
import { textWidth } from "../../fonts/metrics.ts";
import type { ResolvedLocale } from "../../locale/resolve.ts";
import { columnWidth, widest, type PrintedTable } from "../table/print.ts";

/**
 * A tabular figure of Inter in ems, its hyphen and minus sign too: 6.14pt at 9.5pt in bold, measured in Chromium,
 * and a little less in regular. A proportional "0" is 0.63 em, a hyphen 0.47 (#447).
 */
const TABULAR_FIGURE_EM = 0.646;

/**
 * How many characters wide a text prints: its width in Inter over the width of a regular "0". A
 * pivot's columns are mostly figures and its headers bold, which a count of characters misjudges:
 * thirteen months of "2026-01" broke on a landscape page (#447). A number in the body prints in
 * tabular figures (blocks.css), a header in proportional ones.
 */
function characters(text: string, bold: boolean, tabular: boolean): number {
  const weight = bold ? "bold" : "regular";
  const figures = tabular ? (text.match(/[\p{Nd}\-\u2212]/gu) ?? []).length : 0;
  const rest = tabular ? text.replace(/[\p{Nd}\-\u2212]/gu, "") : text;
  return (textWidth(rest, 1, weight) + figures * TABULAR_FIGURE_EM) / textWidth("0", 1, "regular");
}

const DATE_FORMATS: readonly string[] = ["date", "datetime", "time"];

/** A cell as it prints: its text, how many columns it spans, and how it aligns and weighs. */
interface Printed {
  readonly text: string;
  readonly span: number;
  readonly numeric: boolean;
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
 * The width of each column, as its widest cell that spans no other column. The columns of one value
 * under the column field, such as twelve months of a sum, are as wide as the widest of them, so
 * that their numbers have the same room whatever their headers' figures.
 */
function widths(grid: Grid, rows: readonly Row[]): number[] {
  const most = Array.from({ length: grid.columnCount }, () => 0);
  const measure = (c: number, width: number) => {
    const before = most[c] ?? 0;
    if (!widest(before)) most[c] = Math.max(before, width);
  };
  for (const cells of grid.rows.slice(0, grid.headerRows)) {
    cells.forEach((cell, c) => {
      if (cell !== null && span(cell.colSpan) === 1) measure(c, characters(cell.text, true, false));
    });
  }
  for (const row of rows) {
    let c = 0;
    for (const cell of row.cells) {
      const bold = row.total > 0 || cell.total;
      if (cell.span === 1) measure(c, characters(cell.text, bold, cell.numeric));
      c += cell.span;
    }
  }
  return evenValueColumns(grid, most).map(columnWidth);
}

/** The widths with the columns of each value, its totals apart, as wide as the widest of them. */
function evenValueColumns(grid: Grid, most: readonly number[]): number[] {
  const widest = new Map<number, number>();
  const valueOf = (c: number) => {
    const column = grid.dataColumns[c - grid.rowHeaderColumns];
    return column === undefined || column.total !== 0 ? undefined : column.valueIndex;
  };
  most.forEach((width, c) => {
    const value = valueOf(c);
    if (value !== undefined) widest.set(value, Math.max(widest.get(value) ?? 0, width));
  });
  return most.map((width, c) => {
    const value = valueOf(c);
    return value === undefined ? width : (widest.get(value) ?? width);
  });
}

/** The grid as a table to print, its value cells in the report's locale. */
export function printedGrid(grid: Grid, locale: ResolvedLocale): PrintedTable {
  const formats = valueFormats(grid, locale);
  const rows = bodyRows(grid, formats);
  return {
    widths: widths(grid, rows),
    header: headerRows(grid, formats),
    rowCount: rows.length,
    rows: (start, end) => rows.slice(start, end).map((row, i) => rowHtml(row, i === 0)),
  };
}
