// The ceilings of the limits: the most each setting may be, and why. The check refuses a value
// above its ceiling (check.ts), so the server does not start and the command line does not
// render. A ceiling keeps the engine whole, not reports small: below it a report may be slow, but
// ends with a clear error. A measured ceiling is the largest step of the capacity workflow's
// `ceilings` set (scripts/capacity-ceilings.ts) that passed in all three runs in a container of
// 2 CPUs and 2 GiB, with its peak under 90 % of the memory and /healthz under the image's 5 s. A
// few tops follow from something else and say so. The measurements and the reasoning:
// https://github.com/eizedev/pagestone/issues/237#issuecomment-7863869196. A higher ceiling needs
// a new measurement; ceilings that follow the container's memory are #494.
import type { BlockLimits } from "../blocks/limits.ts";
import type { PrintBudget } from "../budget.ts";
import type { ConcurrencySettings } from "./concurrency.ts";
import type { Bound } from "./kinds.ts";

const MIB = 1024 * 1024;
const MINUTE_MS = 60 * 1000;

/** The keys of the settings with a ceiling: every limit, and the time of a job. */
type CeilingKey =
  | "limits.requestBytes"
  | "limits.jobTimeoutMs"
  | "limits.browserStartMs"
  | `limits.budget.${keyof PrintBudget}`
  | `limits.block.${keyof BlockLimits}`
  | `limits.concurrency.${keyof ConcurrencySettings}`
  | "jobs.timeoutMs";

/** Where the ceilings were measured, as the check and the schema say it before a reason. */
export const MEASURED_IN = "measured in a container of 2 CPUs and 2 GiB";

/** The measured tops that others follow. */
const PRINTED_CELLS = 60_000;
const PIVOT_CELLS = 50_000;
const WAIT_LIST = 16;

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
    "the most measured, 4 pictures of 25 million pixels, grew the memory by about 420 MiB",
  ),
  "limits.budget.totalImageBytes": measured(
    32 * MIB,
    "32 MiB of pictures took 1085 MiB; more were not measured",
  ),
  "limits.budget.diagrams": measured(
    200,
    "200 diagrams took 1555 MiB and 234 s; more were not measured",
  ),
  "limits.budget.charts": measured(
    200,
    "200 charts of 1,000 values took 1504 MiB; the values bound the memory, not the count",
  ),
  "limits.budget.chartValues": measured(200_000, "20 charts of 10,000 values each took 1525 MiB"),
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
    "the largest block the other ceilings allow, a picture of 24 MiB, makes 32 MiB of HTML",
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
    24 * MIB,
    "one picture of 23.8 MiB took 1241 MiB, and its HTML fills limits.block.outputBytes; one of 31.7 MiB took 1545 MiB",
  ),
  "limits.block.imagePixels": measured(
    100_000_000,
    "one picture of 100 million pixels took 1590 MiB",
  ),
  "limits.block.svgBytes": measured(
    10 * MIB,
    "limits.budget.totalSvgBytes stops at 10 MiB; one drawing of 9.8 MiB took 1032 MiB, and one of 15.8 MiB 1229 MiB",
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
