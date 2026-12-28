// The ceilings of the limits: the most each setting may be, and why. The check refuses a value
// above its ceiling (check.ts), so the server does not start and the command line does not
// render. A ceiling keeps the engine whole, not reports small: below it a report may be slow, but
// ends with a clear error. A measured ceiling is the largest step of the capacity workflow's
// `ceilings` set (scripts/capacity-ceilings.ts) that passed in all three runs in a container of
// 2 CPUs and 2 GiB, with its peak under 90 % of the memory and /healthz under the image's 5 s.
// Where one thing held the thread and /healthz on 1 CPU passed the 5 s first, as for the edges of
// a diagram and the values of a chart, the ceiling stops below that, and its reason says so. A
// few tops follow from something else and say so. The measurements and the reasoning:
// https://github.com/eizedev/pagestone/issues/237#issuecomment-7863869196, and for the columns of
// a data set, the nesting of a text block and the series, labels and values of a chart,
// https://github.com/eizedev/pagestone/issues/237#issuecomment-7871762662. A higher ceiling needs
// a new measurement; ceilings that follow the container's memory are #494.
import type { BlockLimits } from "../blocks/limits.ts";
import type { PrintBudget } from "../budget.ts";
import type { ChartLimits } from "../charts/limits.ts";
import type { DataLimits } from "../data/limits.ts";
import type { DiagramLimits } from "../diagram/limits.ts";
import type { TextLimits } from "../text/limits.ts";
import type { ConcurrencySettings } from "./concurrency.ts";
import type { Bound } from "./kinds.ts";

const MIB = 1024 * 1024;
const MINUTE_MS = 60 * 1000;

/** The keys of the settings with a ceiling: every limit, and the time of a job. */
export type CeilingKey =
  | "limits.requestBytes"
  | "limits.jobTimeoutMs"
  | "limits.browserStartMs"
  | `limits.budget.${keyof PrintBudget}`
  | `limits.block.${keyof BlockLimits}`
  | `limits.data.${keyof DataLimits}`
  | "limits.data.totalBytes"
  | "limits.data.totalCells"
  | `limits.text.${keyof TextLimits}`
  | `limits.diagram.${keyof DiagramLimits}`
  | `limits.chart.${keyof ChartLimits}`
  | `limits.concurrency.${keyof ConcurrencySettings}`
  | "jobs.timeoutMs";

/** Where the ceilings were measured, as the check and the schema say it before a reason. */
export const MEASURED_IN = "measured in a container of 2 CPUs and 2 GiB";

/** The measured tops that others follow. */
const PRINTED_CELLS = 60_000;
const PIVOT_CELLS = 50_000;
const WAIT_LIST = 16;
const SVG_BYTES = 8 * MIB;
const DATA_BYTES = 128 * MIB;
const DATA_CELLS = 8_000_000;
const TEXT_SOURCE_BYTES = 4 * MIB;
const CHART_VALUES = 25_000;

const measured = (max: number, reason: string): Bound =>
  Object.freeze({ max, reason, measured: true });

/** A top that follows from something else than its own measurement. */
const bound = (max: number, reason: string): Bound =>
  Object.freeze({ max, reason, measured: false });

/** The top of each limit with its reason, in a few words, as the check and the reference page state it. */
export const CEILINGS: Readonly<Record<CeilingKey, Bound>> = Object.freeze({
  "limits.requestBytes": measured(
    256 * MIB,
    "a request of 256 MiB took 1205 MiB, and one of 512 MiB killed the server",
  ),
  "limits.jobTimeoutMs": measured(
    10 * MINUTE_MS,
    "the slowest render measured took 234 s, and 10 minutes leave room for it twice",
  ),
  "limits.browserStartMs": measured(
    5 * MINUTE_MS,
    "the browser started in 1.7 s, and a longer wait only delays the error",
  ),
  "limits.budget.printedCells": measured(
    PRINTED_CELLS,
    "60,000 cells took 1405 MiB, and 100,000 killed Chromium in 1 of 3 runs",
  ),
  "limits.budget.totalTextElements": measured(
    80_000,
    "74,600 short lines took 1634 MiB, and 144,900 took 99 % of the memory",
  ),
  "limits.budget.totalTextBytes": measured(
    8 * MIB,
    "7.5 MiB of prose took 1364 MiB, and 15 MiB killed Chromium",
  ),
  "limits.budget.totalOtherTextBytes": bound(
    8 * MIB,
    "the most measured: a table of one column took about 1,360 MiB on a laptop, and more columns take more",
  ),
  "limits.budget.pages": measured(
    2_400,
    "2,406 pages of short lines took 1634 MiB; cells, elements and bytes bound the memory more than pages",
  ),
  "limits.budget.images": measured(
    1_000,
    "990 pictures took 860 MiB, and a section holds at most 1,000 blocks",
  ),
  "limits.budget.totalImagePixels": measured(
    100_000_000,
    "the most measured, 4 pictures of 25 million pixels, grew the memory by about 415 MiB",
  ),
  "limits.budget.totalImageBytes": measured(
    32 * MIB,
    "32 MiB of pictures took 1120 MiB; more were not measured",
  ),
  "limits.budget.diagrams": measured(
    200,
    "200 diagrams took 1121 MiB and 72 s; more were not measured",
  ),
  "limits.budget.charts": measured(
    200,
    "200 charts of 1,000 values took 1504 MiB; the values bound the memory, not the count",
  ),
  "limits.budget.chartValues": measured(200_000, "20 charts of 10,000 values each took 1723 MiB"),
  "limits.budget.drawingCost": measured(
    400_000,
    "8 drawings of a cost of about 49,000 each took 1507 MiB, and 16 killed Chromium",
  ),
  "limits.budget.totalSvgBytes": measured(
    10 * MIB,
    "8 drawings of 10.5 MiB together took 1507 MiB, and 16 of 21 MiB killed Chromium",
  ),
  "limits.block.tableRows": bound(
    PRINTED_CELLS,
    "the ceiling of limits.budget.printedCells, since a table of one column prints a cell per row",
  ),
  "limits.block.outputBytes": measured(
    32 * MIB,
    "the largest block the other ceilings allow, a picture of 23 MiB, makes 30.7 MiB of HTML",
  ),
  "limits.block.pivotValueColumns": measured(
    100,
    "100 columns cost what the same cells do, so the pivot's cells bound the memory",
  ),
  "limits.block.pivotRows": bound(
    PIVOT_CELLS,
    "the ceiling of limits.block.pivotCells, since a pivot row prints at least one cell",
  ),
  "limits.block.pivotCells": measured(
    PIVOT_CELLS,
    "a pivot of 50,000 cells took 1238 MiB, and one of 100,000 took 95 % of the memory",
  ),
  "limits.block.imageBytes": measured(
    23 * MIB,
    "one picture of 23.8 MiB took 1241 MiB; its HTML, 4/3 of it, must fit limits.block.outputBytes",
  ),
  "limits.block.imagePixels": measured(
    100_000_000,
    "one picture of 100 million pixels took 1590 MiB",
  ),
  "limits.block.svgBytes": measured(
    SVG_BYTES,
    "a drawing of 7.9 MiB, mostly a style sheet, took 1258 MiB and held /healthz 3.3 s; one of 9.9 MiB held it 4.0 s",
  ),
  "limits.data.bytes": measured(DATA_BYTES, "8 million cells as JSON, 111 MiB, took 986 MiB"),
  "limits.data.rows": bound(1_000_000, "the most rows a pivot reads"),
  "limits.data.columns": measured(
    10_000,
    "a million cells in 10,000 columns took 327 MiB, what 40 columns take; more were not measured",
  ),
  "limits.data.cells": measured(
    DATA_CELLS,
    "8 million cells took 850 MiB and held /healthz 3.3 s; 12 million held it 4.8 s",
  ),
  "limits.data.totalBytes": bound(
    DATA_BYTES,
    "the ceiling of limits.data.bytes, since several data sets cost what one of their size does",
  ),
  "limits.data.totalCells": measured(
    DATA_CELLS,
    "4 data sets of 2 million cells took 897 MiB, about what one of 8 million takes",
  ),
  "limits.text.sourceBytes": measured(
    TEXT_SOURCE_BYTES,
    "a block of 4 MiB took 946 MiB and held /healthz 1.1 s, and one of 16 MiB killed Chromium",
  ),
  "limits.text.outputBytes": bound(
    4 * TEXT_SOURCE_BYTES,
    "four times the ceiling of limits.text.sourceBytes, as the defaults are",
  ),
  "limits.text.tableCells": bound(
    PRINTED_CELLS,
    "the ceiling of limits.budget.printedCells, which counts the cells of a text block's tables",
  ),
  "limits.text.nestingDepth": measured(
    5_000,
    "5,000 levels held /healthz 1.0 s, and 20,000 took 23 s and left it unanswered",
  ),
  "limits.diagram.sourceBytes": measured(
    64 * 1024,
    "a flowchart of 2,000 edges, the ceiling of limits.diagram.edges, has 55 KiB of source with short labels; long labels were not measured",
  ),
  "limits.diagram.edges": measured(
    2_000,
    "2,000 edges held /healthz 2.1 s on 1 CPU, and 4,000 held it 3.8 s, too near the image's 5 s",
  ),
  "limits.diagram.outputBytes": bound(
    SVG_BYTES,
    "the ceiling of limits.block.svgBytes, since a diagram's SVG passes the same check as a drawing",
  ),
  "limits.diagram.timeMs": measured(
    30_000,
    "a flowchart of 2,000 edges, the ceiling of limits.diagram.edges, took 4.0 s on 1 CPU; 30 s is room above that, not a measured end",
  ),
  "limits.chart.labelLength": measured(
    4_000,
    "1,000 labels of 4,000 characters held /healthz 1.1 s; longer were not measured",
  ),
  "limits.chart.series": measured(
    1_000,
    "1,000 series took 614 MiB and held /healthz 4.0 s on 1 CPU; more were not measured",
  ),
  "limits.chart.categories": bound(
    CHART_VALUES,
    "the ceiling of limits.chart.values, since each category or slice holds a value",
  ),
  "limits.chart.values": measured(
    CHART_VALUES,
    "a heatmap of 25,000 values held /healthz 4.3 s on 1 CPU, and one of 40,000 left it unanswered",
  ),
  "limits.chart.outputBytes": bound(
    SVG_BYTES,
    "the ceiling of limits.block.svgBytes, since a chart's SVG passes the same check as a drawing",
  ),
  "limits.concurrency.slots": measured(
    4,
    "4 slots took 1889 MiB, and 5 killed Chromium in 2 of 3 runs",
  ),
  "limits.concurrency.waitList": measured(
    WAIT_LIST,
    "18 requests of 64 MiB at once took 1709 MiB; in 1 GiB, 10 killed the server",
  ),
  "limits.concurrency.waitPerCaller": bound(
    WAIT_LIST,
    "the ceiling of limits.concurrency.waitList, which binds first",
  ),
  "jobs.timeoutMs": measured(
    60 * MINUTE_MS,
    "the slowest render measured took 234 s, and a job's PDF is kept 1 hour by default",
  ),
});
