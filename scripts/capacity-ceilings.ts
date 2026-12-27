// The ceiling measurement (#237): each setting of the print budget, the limits of each block, data
// set, text block, diagram and chart, the request size and the concurrency, and the fixed limits
// of SVG, grown in steps from its default until the engine breaks, in the container limited as
// capacity.ts limits it. A step with a setting past its ceiling runs in an image with the
// ceilings lifted, and one past a fixed limit of SVG in an image with those raised too (both in
// capacity-raised.ts). The steps of data, text, diagrams, printing and pictures get a time limit
// of 30 minutes, so they show how long they take rather than the timeout; those of the request
// size, the wait list and the slots keep 60 s.
// capacity.ts runs these with `--set ceilings`.
import { PRINT_BUDGET } from "../src/engine/budget.ts";
import {
  dataRequest,
  diagramRequest,
  largePictureRequest,
  largeSvgRequest,
  lineChartRequest,
  nestedTextRequest,
  noisyPictureRequest,
  pivotRequest,
  requestOfSize,
  smallPicturesRequest,
  styledSvgRequest,
  svgRequest,
  textRequest,
} from "./capacity-ceiling-requests.ts";
import { render, type Scenario } from "./capacity-http.ts";
import { RAISED_IMAGE } from "./capacity-raised.ts";
import { budgetRequest, chartRequest } from "./capacity-request.ts";

const GIB = 1024 * 1024 * 1024;
const MIB = 1024 * 1024;
const KIB = 1024;

/** The settings `values` as the container's environment, by the end of each variable's name. */
const settings = (values: Record<string, number>) =>
  Object.entries(values).map(([name, value]) => `PAGESTONE_LIMITS_${name}=${String(value)}`);

/** A synchronous render may take 30 minutes. */
const LONG = { JOB_TIMEOUT_MS: 1_800_000 };
/**
 * The budget's counts and the limits of each step raised far past any step, so only the measured
 * one can bind.
 */
const OPEN = {
  ...LONG,
  REQUEST_BYTES: GIB,
  BUDGET_PAGES: 10_000_000,
  BUDGET_PRINTED_CELLS: 100_000_000,
  BUDGET_TOTAL_TEXT_ELEMENTS: 100_000_000,
  BUDGET_TOTAL_TEXT_BYTES: GIB,
  BUDGET_TOTAL_OTHER_TEXT_BYTES: GIB,
  BUDGET_DIAGRAMS: 100_000,
  BUDGET_TOTAL_SVG_BYTES: GIB,
  BUDGET_DRAWING_COST: 1_000_000_000,
  BUDGET_IMAGES: 100_000,
  BLOCK_TABLE_ROWS: 100_000_000,
  BLOCK_OUTPUT_BYTES: GIB,
  BLOCK_PIVOT_ROWS: 100_000_000,
  BLOCK_PIVOT_CELLS: 100_000_000,
  BLOCK_PIVOT_VALUE_COLUMNS: 10_000,
  DATA_BYTES: GIB,
  DATA_ROWS: 100_000_000,
  DATA_COLUMNS: 100_000,
  DATA_CELLS: 100_000_000,
  DATA_TOTAL_BYTES: GIB,
  DATA_TOTAL_CELLS: 100_000_000,
  TEXT_SOURCE_BYTES: 64 * MIB,
  TEXT_OUTPUT_BYTES: 256 * MIB,
  TEXT_NESTING_DEPTH: 1_000_000,
  DIAGRAM_SOURCE_BYTES: 16 * MIB,
  DIAGRAM_EDGES: 100_000,
  DIAGRAM_OUTPUT_BYTES: 256 * MIB,
  DIAGRAM_TIME_MS: 1_800_000,
};

/**
 * One request built once, when the scenario runs, and sent `times` at once. Every request comes
 * from one address, so the share per caller is as large as the requests sent.
 */
function scenario(
  build: () => string,
  values: Record<string, number> = {},
  image?: string,
  times = 1,
): Scenario {
  const share = times > 1 ? { CONCURRENCY_WAIT_PER_CALLER: times } : {};
  return {
    env: settings({ ...values, ...share }),
    send: (url) => {
      const body = build();
      return Array.from({ length: times }, () => render(url, body));
    },
    ...(image === undefined ? {} : { image }),
  };
}

const raised = (build: () => string) => scenario(build, OPEN, RAISED_IMAGE);
const opened = (build: () => string, values: Record<string, number> = {}) =>
  scenario(build, { ...OPEN, ...values });

/** The request size, and requests of the default size held in the wait list. */
const REQUEST: Record<string, Scenario> = {
  "request-64m": scenario(() => requestOfSize(63)),
  ...Object.fromEntries(
    [128, 192, 256, 512].map((mib) => [
      `request-${String(mib)}m`,
      scenario(() => requestOfSize(mib - 1), { REQUEST_BYTES: GIB }),
    ]),
  ),
  // a slot or two and the wait list of 4: the rest is refused before its body is read
  "wait-4x64m": scenario(() => requestOfSize(63), {}, undefined, 6),
  "wait-8x64m": scenario(() => requestOfSize(63), { CONCURRENCY_WAIT_LIST: 8 }, undefined, 10),
  "wait-16x64m": scenario(() => requestOfSize(63), { CONCURRENCY_WAIT_LIST: 16 }, undefined, 18),
};

/**
 * Data sets: cells per data set and per request, and columns of a data set of a million cells,
 * read and summed up by a pivot each.
 */
const DATA: Record<string, Scenario> = {
  "data-1m-csv": scenario(() => dataRequest(1_000_000, "csv"), LONG),
  ...Object.fromEntries(
    [4, 8, 12, 16, 32].map((m) => [
      `data-${String(m)}m-csv`,
      opened(() => dataRequest(m * 1_000_000, "csv")),
    ]),
  ),
  "data-4x2m-csv": opened(() => dataRequest(2_000_000, "csv", 4)),
  ...Object.fromEntries(
    [1, 4, 8].map((m) => [
      `data-${String(m)}m-json`,
      opened(() => dataRequest(m * 1_000_000, "json")),
    ]),
  ),
  ...Object.fromEntries(
    [1000, 2000, 5000, 10_000].map((columns) => [
      `data-columns-${String(columns / 1000)}k`,
      opened(() => dataRequest(1_000_000, "csv", 1, columns)),
    ]),
  ),
};

/**
 * Text: bytes of long paragraphs, elements of short ones, one block past its limit, and one of
 * deep nesting.
 */
const TEXT: Record<string, Scenario> = {
  ...Object.fromEntries(
    [2, 4, 8, 16].map((mib) => [
      `text-prose-${String(mib)}m`,
      opened(() => textRequest(mib * 4, 240 * KIB, "prose")),
    ]),
  ),
  ...Object.fromEntries(
    [1, 4, 16].map((mib) => [
      `text-block-${String(mib)}m`,
      opened(() => textRequest(1, mib * 1024 * KIB, "prose")),
    ]),
  ),
  ...Object.fromEntries(
    [20, 40, 80, 160, 320].map((k) => [
      `text-short-${String(k)}k`,
      opened(() => textRequest(k / 10, 117 * KIB, "short")),
    ]),
  ),
  ...Object.fromEntries(
    [1000, 5000, 20_000].map((depth) => [
      `text-nesting-${String(depth / 1000)}k`,
      opened(() => nestedTextRequest(depth)),
    ]),
  ),
};

/** Diagrams: how many, and how large one is. */
const DIAGRAMS: Record<string, Scenario> = {
  ...Object.fromEntries(
    [20, 50, 100, 150, 200].map((count) => [
      `diagrams-${String(count)}`,
      opened(() => diagramRequest(count, 50)),
    ]),
  ),
  "diagram-500e": opened(() => diagramRequest(1, 500)),
  ...Object.fromEntries(
    [1000, 2000, 4000].map((edges) => [
      `diagram-${String(edges)}e`,
      raised(() => diagramRequest(1, edges)),
    ]),
  ),
};

/** Printed cells and pages, of a table and of a pivot, and a pivot's columns. */
const PRINT: Record<string, Scenario> = {
  ...Object.fromEntries(
    [2, 3, 5, 7.5].map((times) => [
      `cells-${String((times * PRINT_BUDGET.printedCells) / 1000)}k`,
      opened(() => JSON.stringify(budgetRequest(times))),
    ]),
  ),
  "pivot-20k": opened(() => pivotRequest(1500, 12)),
  "pivot-50k": opened(() => pivotRequest(3750, 12)),
  "pivot-100k": opened(() => pivotRequest(7500, 12)),
  "pivot-wide-100": opened(() => pivotRequest(198, 100)),
};

/** The limits of one chart raised far past any step, so only the measured one can bind. */
const CHART_OPEN = {
  CHART_LABEL_LENGTH: 100_000,
  CHART_SERIES: 100_000,
  CHART_CATEGORIES: 1_000_000,
  CHART_VALUES: 1_000_000,
  CHART_OUTPUT_BYTES: GIB,
  BUDGET_CHART_VALUES: 1_000_000,
};

/**
 * Charts: more of them than the default, each smaller than the limit of one chart, with the chart
 * values at 200,000, where 20 charts at the limit fit 2 GiB (#237). Then one chart past the limits
 * of one: more values, more series, longer labels.
 */
const CHARTS: Record<string, Scenario> = {
  ...Object.fromEntries(
    [
      [50, 4000],
      [100, 2000],
      [200, 1000],
    ].map(([count = 0, values = 0]) => [
      `charts-${String(count)}x${String(values / 1000)}k`,
      opened(() => JSON.stringify(chartRequest(count, values)), {
        BUDGET_CHARTS: count,
        BUDGET_CHART_VALUES: 200_000,
      }),
    ]),
  ),
  ...Object.fromEntries(
    [20, 25, 40].map((k) => [
      `chart-values-${String(k)}k`,
      opened(() => JSON.stringify(chartRequest(1, k * 1000)), CHART_OPEN),
    ]),
  ),
  // 10,000 values spread over more series, each with a name in the legend
  ...Object.fromEntries(
    [100, 400, 1000].map((series) => [
      `chart-series-${String(series)}`,
      opened(() => lineChartRequest(series, 10_000 / series), CHART_OPEN),
    ]),
  ),
  // 1,000 categories, each label measured and shortened to fit
  ...Object.fromEntries(
    [1000, 4000].map((length) => [
      `chart-labels-${String(length / 1000)}k`,
      opened(() => lineChartRequest(1, 1000, length), CHART_OPEN),
    ]),
  ),
};

/** Pictures: how many, the pixels and the bytes of one. */
const PICTURES: Record<string, Scenario> = {
  ...Object.fromEntries(
    [20, 200, 990].map((count) => [
      `images-${String(count)}`,
      opened(() => smallPicturesRequest(count)),
    ]),
  ),
  ...Object.fromEntries(
    [
      [50, 7072],
      [75, 8661],
      [100, 10_000],
    ].map(([mega = 0, side = 0]) => [
      `image-${String(mega)}mpx`,
      opened(() => largePictureRequest(side), {
        BLOCK_IMAGE_PIXELS: side * side,
        BUDGET_TOTAL_IMAGE_PIXELS: side * side,
      }),
    ]),
  ),
  "image-10mib": opened(() => noisyPictureRequest(1860)),
  // one picture past the byte limit of one, of noise at about 3 bytes per pixel (#502). Past
  // 32 MiB, the template's HTML limit refuses it before printing.
  ...Object.fromEntries(
    [16, 24, 32].map((mib) => [
      `image-${String(mib)}mib`,
      opened(() => noisyPictureRequest(Math.floor(Math.sqrt((mib * 0.99 * MIB) / 3))), {
        BLOCK_IMAGE_BYTES: GIB,
        BUDGET_TOTAL_IMAGE_BYTES: GIB,
      }),
    ]),
  ),
};

/**
 * SVG drawings of 49,000 elements each: the drawing cost and bytes of all of them. And one drawing
 * past the byte limit of one, of 40,000 paths or mostly a style sheet (#502).
 */
const SVG: Record<string, Scenario> = {
  ...Object.fromEntries(
    [2, 4, 8, 16, 32].map((count) => [
      `svg-${String(count)}x49k`,
      count === 2 ? scenario(() => svgRequest(2, 49_000)) : opened(() => svgRequest(count, 49_000)),
    ]),
  ),
  ...Object.fromEntries(
    [2, 4, 8, 10, 16].map((mib) => [
      `svg-${String(mib)}mib`,
      opened(() => largeSvgRequest(mib), { BLOCK_SVG_BYTES: GIB }),
    ]),
  ),
  ...Object.fromEntries(
    [4, 8, 10, 16].map((mib) => [
      `svg-css-${String(mib)}mib`,
      opened(() => styledSvgRequest(mib), { BLOCK_SVG_BYTES: GIB }),
    ]),
  ),
};

/** Slots set above what the container's memory gives, each with a render of the defaults. */
const SLOTS: Record<string, Scenario> = Object.fromEntries(
  [2, 3, 4, 5, 6].map((slots) => [
    `slots-${String(slots)}`,
    scenario(() => JSON.stringify(budgetRequest()), { CONCURRENCY_SLOTS: slots }, undefined, slots),
  ]),
);

export const CEILINGS: Record<string, Scenario> = {
  ...REQUEST,
  ...DATA,
  ...TEXT,
  ...DIAGRAMS,
  ...PRINT,
  ...CHARTS,
  ...PICTURES,
  ...SVG,
  ...SLOTS,
};
