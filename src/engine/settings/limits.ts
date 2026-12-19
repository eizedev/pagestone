// The limits of a render as settings: the size of a request, the time of a render and of the
// browser's start, the print budget, and the limits of each block, data set, text block, diagram
// and chart. Each is a whole number `limits.<...>` with the engine's default and its ceiling
// (ceilings.ts). settings.ts puts them into the table of every setting; renderOptionsOf hands
// them to renderPdf, which checks them again for code that calls it without the settings.
import { BLOCK_LIMITS, type BlockLimits } from "../blocks/limits.ts";
import { PRINT_BUDGET, type PrintBudget } from "../budget.ts";
import { CHART_LIMITS, type ChartLimits } from "../charts/limits.ts";
import { DATA_LIMITS, type DataLimits } from "../data/limits.ts";
import { REQUEST_BYTES, REQUEST_DATA_LIMITS, type RequestDataLimits } from "../data/sets.ts";
import { DIAGRAM_LIMITS, type DiagramLimits } from "../diagram/limits.ts";
import { JOB_LIMITS } from "../job.ts";
import { BROWSER_START_TIMEOUT_MS } from "../pdf/chromium/start-limit.ts";
import { TEXT_LIMITS, type TextLimits } from "../text/limits.ts";
import { CEILINGS, type CeilingKey } from "./ceilings.ts";
import { groupOf, keysOf, setting } from "./define.ts";
import type { Setting, SettingValue } from "./kinds.ts";

/** The limits of a render once they are checked. */
export interface RenderLimits {
  /** The most bytes of a request body, checked before it is parsed. */
  readonly requestBytes: number;
  /** The most milliseconds one render may take. */
  readonly jobTimeoutMs: number;
  /** The most milliseconds the browser may take to start and pass its check. */
  readonly browserStartMs: number;
  readonly budget: PrintBudget;
  /**
   * Only the block limits the operator set. A template's own block limits apply where the operator
   * set none (checkBlockLimits), such as the 18 pivot columns of report-landscape, so the defaults
   * must not stand in for the rest.
   */
  readonly blockLimits: Partial<BlockLimits>;
  /** The limits of each data set. */
  readonly dataLimits: DataLimits;
  /** The limits of all data sets of a request together. */
  readonly requestDataLimits: RequestDataLimits;
  /** The limits of each text block. */
  readonly textLimits: TextLimits;
  /** The limits of each diagram. */
  readonly diagramLimits: DiagramLimits;
  /** The limits of each chart. */
  readonly chartLimits: ChartLimits;
}

/** The group of the limits of a render. */
const GROUP = "limits";

/** Where the limits of a data set and of all data sets of a request have their reasons. */
const DATA_DOCS = "concepts/data.md#limits";

/** Where each block limit has its reason: the limits page, or the block's own section. */
const BLOCK_DOCS: Readonly<Partial<Record<keyof BlockLimits, string>>> = {
  imageBytes: "reference/blocks.md#image",
  imagePixels: "reference/blocks.md#image",
  svgBytes: "reference/blocks.md#svg-drawing",
};

/**
 * The limits of one step, each a setting `limits.<step>.<name>` of at least 1 with its ceiling,
 * explained at `docs`: the limits of each data set, text block, diagram and chart.
 */
const stepSettings = <T extends { readonly [K in keyof T]: number }>(
  step: "data" | "text" | "diagram" | "chart",
  table: T,
  docs: string,
) =>
  keysOf(table).map((name) => {
    const key = `${GROUP}.${step}.${name}` as const;
    return setting(key, table[name], 1, docs, CEILINGS[key as CeilingKey]);
  });

/** The key of a limit of all data sets of a request: `limits.data.totalBytes` for `bytes`. */
const totalKey = (name: keyof RequestDataLimits) =>
  `${GROUP}.data.total${name === "bytes" ? "Bytes" : "Cells"}` as const;

/** The three limits of a render that stand on their own, with their defaults. */
const OWN = {
  requestBytes: REQUEST_BYTES,
  jobTimeoutMs: JOB_LIMITS.timeoutMs,
  browserStartMs: BROWSER_START_TIMEOUT_MS,
};

/** Where each of the three has its reason. */
const OWN_DOCS: Readonly<Record<keyof typeof OWN, string>> = {
  requestBytes: "concepts/limits.md#the-size-of-a-request",
  jobTimeoutMs: "concepts/index.md#the-time-limit-of-a-render",
  browserStartMs: "concepts/index.md#the-time-limit-of-a-render",
};

/**
 * The limits of a render, in the order the reference page lists them. A budget limit of 0 forbids
 * what it counts; every other limit needs at least 1 (docs/concepts/limits.md, "Setting the
 * limits").
 */
export const LIMIT_SETTINGS: readonly Setting[] = Object.freeze([
  ...keysOf(OWN).map((name) =>
    setting(`${GROUP}.${name}`, OWN[name], 1, OWN_DOCS[name], CEILINGS[`${GROUP}.${name}`]),
  ),
  ...keysOf(PRINT_BUDGET).map((name) =>
    setting(
      `${GROUP}.budget.${name}`,
      PRINT_BUDGET[name],
      0,
      "concepts/limits.md#the-print-budget",
      CEILINGS[`${GROUP}.budget.${name}`],
    ),
  ),
  ...keysOf(BLOCK_LIMITS).map((name) =>
    setting(
      `${GROUP}.block.${name}`,
      BLOCK_LIMITS[name],
      1,
      BLOCK_DOCS[name] ?? "concepts/limits.md#the-limits-of-each-block",
      CEILINGS[`${GROUP}.block.${name}`],
    ),
  ),
  ...stepSettings("data", DATA_LIMITS, DATA_DOCS),
  ...keysOf(REQUEST_DATA_LIMITS).map((name) =>
    setting(totalKey(name), REQUEST_DATA_LIMITS[name], 1, DATA_DOCS, CEILINGS[totalKey(name)]),
  ),
  ...stepSettings("text", TEXT_LIMITS, "concepts/text.md#limits"),
  ...stepSettings("diagram", DIAGRAM_LIMITS, "concepts/diagrams.md#limits"),
  ...stepSettings("chart", CHART_LIMITS, "concepts/charts.md#limits"),
]);

/**
 * The limits of a render out of `all`, the checked values over the defaults, except the block
 * limits, which hold only what was set in `values`.
 */
export function renderLimitsOf(
  all: Readonly<Record<string, SettingValue>>,
  values: Readonly<Record<string, SettingValue>>,
): RenderLimits {
  return {
    ...groupOf(all, GROUP, OWN),
    budget: groupOf(all, `${GROUP}.budget`, PRINT_BUDGET),
    blockLimits: Object.freeze(
      Object.fromEntries(
        keysOf(BLOCK_LIMITS)
          .filter((name) => Object.hasOwn(values, `${GROUP}.block.${name}`))
          .map((name) => [name, values[`${GROUP}.block.${name}`]]),
      ),
    ),
    dataLimits: groupOf(all, `${GROUP}.data`, DATA_LIMITS),
    requestDataLimits: Object.freeze({
      bytes: all[totalKey("bytes")] as number,
      cells: all[totalKey("cells")] as number,
    }),
    textLimits: groupOf(all, `${GROUP}.text`, TEXT_LIMITS),
    diagramLimits: groupOf(all, `${GROUP}.diagram`, DIAGRAM_LIMITS),
    chartLimits: groupOf(all, `${GROUP}.chart`, CHART_LIMITS),
  };
}
