// A chart block as HTML: the columns of a data set turned into the plain chart charts/spec.ts
// describes, drawn by ECharts on the server and placed inline. Each row of the data is one
// category, in the order of the data; nothing is summed, a pivot does that. Every name is looked
// up in the data set's list of columns, and an error names the block's field, never a value from
// the data; the column's name only with render.namesInProblems (problem-names.ts).
import { ENGINE_ID_PREFIX } from "../html/html.ts";
import { chartFits, renderChart } from "../charts/echarts/renderer.ts";
import {
  CHART_LIMITS,
  CHART_SIZE_PT,
  ChartError,
  overChart,
  type ChartLimits,
} from "../charts/limits.ts";
import type { Category, ChartSpec, Series, Target } from "../charts/spec.ts";
import { chartDesign, type ChartDesign } from "../charts/theme.ts";
import { decimalText } from "../decimal/decimal.ts";
import type { Cell, Table, WallTime } from "../data/table.ts";
import { markup, trustedHtml, type Html } from "../html/html.ts";
import { ALL_CHART_FIELDS, CHART_FIELDS, type ChartField } from "../schema/blocks/chart.ts";
import type { ChartBlock } from "../schema/types.ts";
import { dataOf, type BlockContext } from "./context.ts";
import { fieldOfPart, inBlockWords, type HeatmapRows } from "./chart-errors.ts";
import { BlockError } from "./limits.ts";
import { DEFAULT_ROOM } from "./room.ts";
import { nameColumns } from "../problem-names.ts";
import { columnIndex } from "./table/rows.ts";
import { dateFormatOf, decimalValue, formatOf, noNumber } from "./values.ts";
import { warnMoved } from "../warnings.ts";

/** A chart's height against its width. */
const CHART_ASPECT = 9 / 16;

/** The height against the width a round chart may take in a column. */
const ROUND_ASPECT: Partial<Record<ChartBlock["chart"], number>> = { pie: 1, gauge: 3 / 4 };

/**
 * The size a chart is drawn at, in points: the width of its room, the page's or its column's, at
 * 16:9. It prints at that size, so its text keeps the size of its token in a column too (#283).
 */
function chartSize(
  context: BlockContext,
  type: ChartBlock["chart"],
): { width: number; height: number } {
  // a page wider than a chart may be, such as A2 landscape, gets the widest chart
  const width = Math.min((context.room ?? DEFAULT_ROOM).width, CHART_SIZE_PT.max);
  // a pie and a gauge are round: in a column they take more height against their width, a pie up
  // to its width and a gauge three quarters of it, so they keep their size beside their texts,
  // but never more than a chart across an A4 page
  const height = width * CHART_ASPECT;
  const round = ROUND_ASPECT[type];
  if (round !== undefined) {
    return {
      width,
      height: Math.max(height, Math.min(width * round, DEFAULT_ROOM.width * CHART_ASPECT)),
    };
  }
  return { width, height };
}

/**
 * Whether the chart stays understandable drawn `width` wide (charts/echarts/fit.ts). A block that
 * cannot be drawn counts as fitting: renderChartBlock then fails it at its field.
 */
export function chartBlockFits(block: ChartBlock, context: BlockContext, width: number): boolean {
  try {
    checkFields(block);
    const table = dataOf(block, context);
    const date = dateFormatOf(context.locale, block.date, "/date");
    const room = { ...(context.room ?? DEFAULT_ROOM), width };
    const limits = limitsOf(context);
    return chartFits(chartOf(block, table, date, limits).chart, {
      ...chartSize({ ...context, room }, block.chart),
      limits,
      locale: context.locale,
      design: (context.charts ?? ALONE).design,
      ...defined({ valueFormat: block.number, dateFormat: block.date }),
    });
  } catch (error) {
    if (error instanceof BlockError || error instanceof ChartError) return true;
    throw error;
  }
}

/** How the charts of one document are drawn: the template's design, and an id for each chart. */
export interface ChartPlacement {
  readonly design: ChartDesign;
  /** The next id, unique in the document, such as `ps-chart-3`. */
  readonly nextId: () => string;
}

/**
 * A BlockError for a field the chart type needs and lacks, or has and does not take: the rules
 * validation checks (CHART_FIELDS), again for a block rendered without it, such as by renderBlock.
 */
function checkFields(block: ChartBlock): void {
  const { needs, may }: { needs: readonly ChartField[]; may: readonly ChartField[] } =
    CHART_FIELDS[block.chart];
  for (const field of needs) {
    if (block[field] === undefined) {
      throw new BlockError("block-value", `A ${block.chart} chart needs ${field}.`, `/${field}`);
    }
  }
  for (const field of ALL_CHART_FIELDS) {
    if (block[field] !== undefined && !needs.includes(field) && !may.includes(field)) {
      throw new BlockError("block-value", `A ${block.chart} chart takes no ${field}.`, `/${field}`);
    }
  }
}

/** A cell as a category: text or a date as it is, a whole number, such as a year, as its digits. */
function category(cell: Cell, path: string, row: number): Category {
  if (typeof cell === "string" || (typeof cell === "object" && cell !== null)) return cell;
  if (typeof cell === "number" && Number.isSafeInteger(cell)) return String(cell);
  throw new BlockError(
    "block-value",
    `Row ${String(row + 1)} holds a category that is empty, or no text, date or whole number.`,
    path,
  );
}

/**
 * A ChartError for more rows than a chart has categories or slices, before any row is read: each
 * row of a line, bar or pie chart is one.
 */
function checkRows(table: Table, { categories }: ChartLimits): void {
  if (table.rows.length > categories) {
    throw overChart(
      new ChartError(
        "chart-too-many-categories",
        `The chart has more than ${String(categories)} categories.`,
      ),
      categories,
    );
  }
}

/**
 * A cell as a value: a number, or null for an empty cell, which leaves a gap. Text is what a CSV
 * column, or numbers written as JSON strings, hold until the data set's types say number; a blank
 * cell of such a column is empty text, and a gap only once the column is a number.
 */
function value(cell: Cell, path: string, row: number): number | null {
  if (cell === null || typeof cell === "number") return cell;
  throw new BlockError("block-value", `Row ${String(row + 1)} ${noNumber(cell, "a gap")}`, path);
}

/** The values of a named column, one per row. */
function column<T>(
  table: Table,
  name: string,
  path: string,
  read: (cell: Cell, path: string, row: number) => T,
) {
  const index = columnIndex(table, name, path);
  try {
    return table.rows.map((row, i) => read(row[index] ?? null, path, i));
  } catch (error) {
    throw nameColumns(error, name);
  }
}

/** The key of a category, so a date and the same text stay two categories. */
const key = (category: Category) =>
  typeof category === "string" ? `t${category}` : `${category.kind}${String(category.ms)}`;

/** Each category once, in the order of its first row, with its place and that row. */
function distinct(categories: readonly Category[]) {
  const places = new Map<string, number>();
  const list: Category[] = [];
  const rows: number[] = [];
  categories.forEach((each, row) => {
    if (!places.has(key(each))) {
      places.set(key(each), list.length);
      list.push(each);
      rows.push(row);
    }
  });
  return { list, rows, place: (each: Category) => places.get(key(each)) ?? 0 };
}

/**
 * A ChartError for a grid past the chart's limits, before it is built: its size grows with the
 * columns times the rows, which a data set of many rows could make far larger than the data.
 */
function checkGrid(columns: number, rows: number, { categories, values }: ChartLimits): void {
  if (columns > categories || rows > categories) {
    throw overChart(
      new ChartError(
        "chart-too-many-categories",
        `The heatmap has more than ${String(categories)} columns or rows.`,
      ),
      categories,
    );
  }
  if (columns * rows > values) {
    throw overChart(
      new ChartError("chart-too-many-values", `The heatmap has more than ${String(values)} cells.`),
      values,
    );
  }
}

/** A heatmap's grid from one row per cell, and the row of each part; a cell given twice is refused. */
function heatmap(
  block: ChartBlock,
  table: Table,
  limits: ChartLimits,
): { chart: ChartSpec; rows: HeatmapRows } {
  const xs = column(table, block.x ?? "", "/x", category);
  const ys = column(table, block.y ?? "", "/y", category);
  const values = column(table, block.value ?? "", "/value", value);
  const x = distinct(xs);
  const y = distinct(ys);
  checkGrid(x.list.length, y.list.length, limits);
  const grid = y.list.map(() => x.list.map((): number | null | undefined => undefined));
  const cells = y.list.map(() => x.list.map(() => -1));
  values.forEach((each, i) => {
    const across = y.place(ys[i] as Category);
    const at = x.place(xs[i] as Category);
    const first = cells[across]?.[at] ?? -1;
    if (first >= 0) {
      const rows = `Rows ${String(first + 1)} and ${String(i + 1)}`;
      const error = new BlockError(
        "block-value",
        `${rows} give the same cell of the heatmap.`,
        "/value",
      );
      throw nameColumns(error, block.x ?? "", block.y ?? "");
    }
    (grid[across] as (number | null | undefined)[])[at] = each;
    (cells[across] as number[])[at] = i;
  });
  const filled = grid.map((row) => row.map((each) => each ?? null));
  const options = defined({ labels: block.labels });
  const chart: ChartSpec = {
    type: "heatmap",
    x: x.list,
    y: y.list,
    values: filled,
    ...titleOf(block),
    ...options,
  };
  return { chart, rows: { x: x.rows, y: y.rows, cells } };
}

/**
 * The chart the block's columns describe, for checkChart and ECharts. checkFields has made sure
 * each field the chart type needs is there.
 */
function chartOf(
  block: ChartBlock,
  table: Table,
  date: (value: WallTime) => string,
  limits: ChartLimits,
): { chart: ChartSpec; rows?: HeatmapRows } {
  switch (block.chart) {
    case "line":
    case "bar":
      return { chart: cartesian(block, table, limits) };
    case "pie":
      return { chart: pie(block, table, date, limits) };
    case "gauge":
      return { chart: gauge(block, table) };
    case "heatmap":
      return heatmap(block, table, limits);
  }
}

/** The target with its value as a number, which may come as an exact decimal. */
const targetOf = ({ value: given, label }: NonNullable<ChartBlock["target"]>): Target => ({
  value: Number(decimalText(decimalValue(given, "/target/value"))),
  label,
});

/** A line or bar chart: a category per row, a series per value column. */
function cartesian(block: ChartBlock, table: Table, limits: ChartLimits): ChartSpec {
  checkRows(table, limits);
  const categories = column(table, block.category ?? "", "/category", category);
  const series: Series[] = (block.series ?? []).map(({ column: name, label }, i) => ({
    name: label ?? name,
    values: column(table, name, `/series/${String(i)}/column`, value),
  }));
  const { target, valueAxis, categoryAxis } = block;
  const shared = defined({ target: target && targetOf(target), valueAxis, categoryAxis });
  const shown = { categories, series, ...titleOf(block), ...shared };
  return block.chart === "line"
    ? { type: "line", ...shown, ...defined({ area: block.area, labels: block.labels }) }
    : {
        type: "bar",
        ...shown,
        ...defined({ stacked: block.stacked, horizontal: block.horizontal, labels: block.labels }),
      };
}

/** A pie: a slice per row. A slice's label is text, so a date shows in the block's date format. */
function pie(
  block: ChartBlock,
  table: Table,
  date: (value: WallTime) => string,
  limits: ChartLimits,
): ChartSpec {
  checkRows(table, limits);
  const labels = column(table, block.category ?? "", "/category", category);
  const values = column(table, block.value ?? "", "/value", value);
  const slices = labels.map((label, i) => {
    const each = values[i];
    if (each === null || each === undefined) {
      const error = new BlockError("block-value", "Holds an empty slice value.", "/value");
      throw nameColumns(error, block.value ?? "");
    }
    return { label: typeof label === "string" ? label : date(label), value: each };
  });
  const options = defined({ donut: block.donut, share: block.share });
  return { type: "pie", slices, ...titleOf(block), ...options };
}

/** A gauge: the value of the data set's one row. */
function gauge(block: ChartBlock, table: Table): ChartSpec {
  if (table.rows.length !== 1) {
    throw new BlockError("block-value", "A gauge needs a data set of one row.", "/data");
  }
  const [figure] = column(table, block.value ?? "", "/value", value);
  if (figure === null || figure === undefined) {
    const error = new BlockError("block-value", "Holds an empty gauge value.", "/value");
    throw nameColumns(error, block.value ?? "");
  }
  const options = defined({ min: block.min, max: block.max, label: block.label });
  return { type: "gauge", value: figure, ...titleOf(block), ...options };
}

const titleOf = (block: ChartBlock) => (block.title === undefined ? {} : { title: block.title });

/** The options that are set; checkChart refuses a field that is there but undefined. */
function defined<T extends object>(options: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(options).filter(([, each]) => each !== undefined),
  ) as Partial<T>;
}

/** The limits of a chart: the operator's in the context, else CHART_LIMITS. */
const limitsOf = (context: BlockContext): ChartLimits => ({
  ...CHART_LIMITS,
  ...context.chartLimits,
});

/** Without a document around it, a chart takes the default design and the one id below. */
const ALONE: ChartPlacement = { design: chartDesign(), nextId: () => `${ENGINE_ID_PREFIX}chart-1` };

export function renderChartBlock(block: ChartBlock, context: BlockContext): Html {
  checkFields(block);
  const table = dataOf(block, context);
  // a format that cannot be used fails at its field, before the chart is drawn
  formatOf(context.locale, block.number, "/number");
  const date = dateFormatOf(context.locale, block.date, "/date");
  const placement = context.charts ?? ALONE;
  const limits = limitsOf(context);
  const { chart, rows } = chartOf(block, table, date, limits);
  const svg = inBlockWords(
    block,
    () =>
      renderChart(chart, {
        ...chartSize(context, block.chart),
        id: placement.nextId(),
        locale: context.locale,
        design: placement.design,
        budget: context.budget,
        limits,
        // a warning at the block's field rather than the chart's part, as an error
        warn: warnMoved(context.warn, (path) => fieldOfPart(path, block)),
        ...defined({ valueFormat: block.number, dateFormat: block.date }),
      }),
    rows,
  );
  // renderChart built the SVG from checked values and passed it through the SVG check
  return markup`<div class="ps-chart">${trustedHtml(svg)}</div>`;
}
