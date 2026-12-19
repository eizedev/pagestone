// A chart block's errors in the author's words. The chart a block builds (charts/spec.ts) has parts
// of its own, such as `/series/0/values/2`; an error at such a part is put at the block's field
// that holds it, such as `/series/0/column`, with the data set's row, counted from 1. No value goes
// into the message, and the column's name only with render.namesInProblems (problem-names.ts):
// both can be customer data.
import { ChartError } from "../charts/limits.ts";
import { nameColumns } from "../problem-names.ts";
import type { ChartBlock } from "../schema/types.ts";

/**
 * The data row of each part of a heatmap: its x and y categories are each value once, at the row
 * that first holds it, and each cell is the row that gives it. A line, bar or pie chart has a
 * category per row, in order, and needs none.
 */
export interface HeatmapRows {
  readonly x: readonly number[];
  readonly y: readonly number[];
  readonly cells: readonly (readonly number[])[];
}

/** Where a part of the chart is in the block: its field, the part's name there and its row. */
interface Place {
  readonly field: string;
  readonly what?: string;
  readonly row?: number | undefined;
}

/** A rule of where a part of the chart is in the block: the part's path, and its place. */
type Rule = readonly [
  RegExp,
  (match: readonly string[], block: ChartBlock, heatmap?: HeatmapRows) => Place,
];

const at = (text: string | undefined) => Number(text ?? 0);

const RULES: readonly Rule[] = [
  [/^\/categories$/, () => ({ field: "/category" })],
  [/^\/categories\/(\d+)$/, ([, j]) => ({ field: "/category", what: "The category", row: at(j) })],
  [
    /^\/series\/(\d+)\/name$/,
    ([, i], block) => {
      const named = block.series?.[at(i)]?.label !== undefined;
      return {
        field: `/series/${String(at(i))}/${named ? "label" : "column"}`,
        what: "The series name",
      };
    },
  ],
  [
    /^\/series\/(\d+)\/values\/(\d+)$/,
    ([, i, j]) => ({ field: `/series/${String(at(i))}/column`, what: "The value", row: at(j) }),
  ],
  // the slices as a whole, such as too many of them: the values
  [/^\/slices$/, () => ({ field: "/value" })],
  [
    /^\/slices\/(\d+)\/label$/,
    ([, j]) => ({ field: "/category", what: "The category", row: at(j) }),
  ],
  [/^\/slices\/(\d+)\/value$/, ([, j]) => ({ field: "/value", what: "The value", row: at(j) })],
  // a gauge's value is the one row's
  [/^\/value$/, () => ({ field: "/value", what: "The value", row: 0 })],
  [/^\/(x|y)$/, ([, axis]) => ({ field: `/${axis ?? "x"}` })],
  [
    /^\/(x|y)\/(\d+)$/,
    ([, axis, j], _block, heatmap) => {
      const name = axis === "y" ? "y" : "x";
      return { field: `/${name}`, what: `The ${name} category`, row: heatmap?.[name][at(j)] };
    },
  ],
  [
    /^\/values\/(\d+)\/(\d+)$/,
    ([, r, c], _block, heatmap) => ({
      field: "/value",
      what: "The value",
      row: heatmap?.cells[at(r)]?.[at(c)],
    }),
  ],
];

/** The block's place of the chart's part at `path`, or undefined for a part the block names as it is. */
function placeOf(path: string, block: ChartBlock, heatmap?: HeatmapRows): Place | undefined {
  for (const [pattern, place] of RULES) {
    const match = pattern.exec(path);
    if (match !== null) return place(match, block, heatmap);
  }
  return undefined;
}

/** The column the block's `field` names, such as `/series/0/column`, or undefined for another field. */
function columnAt(block: ChartBlock, field: string): string | undefined {
  const series = /^\/series\/(\d+)\/column$/.exec(field)?.[1];
  if (series !== undefined) return block.series?.[Number(series)]?.column;
  const { category, value, x, y } = block;
  return new Map([
    ["/category", category],
    ["/value", value],
    ["/x", x],
    ["/y", y],
  ]).get(field);
}

/** The block's field of the chart's part at `path`, as an error or a warning there is put; else `path`. */
export const fieldOfPart = (path: string, block: ChartBlock): string =>
  placeOf(path, block)?.field ?? path;

/**
 * `draw`'s result, or its ChartError at the block's field instead of the chart's part. An error at
 * a part with a fault (charts/check.ts) gets a message in the block's words: the row, the part as
 * the block names it, and the fault.
 */
export function inBlockWords<T>(block: ChartBlock, draw: () => T, heatmap?: HeatmapRows): T {
  try {
    return draw();
  } catch (error) {
    if (!(error instanceof ChartError)) throw error;
    const place = placeOf(error.path, block, heatmap);
    if (place === undefined) throw error;
    error.path = place.field;
    const column = columnAt(block, place.field);
    if (column !== undefined) nameColumns(error, column);
    if (error.fault !== "" && place.what !== undefined) {
      const row = place.row === undefined ? "" : `Row ${String(place.row + 1)}: `;
      error.message = `${row}${place.what} ${error.fault}`;
    }
    throw error;
  }
}
