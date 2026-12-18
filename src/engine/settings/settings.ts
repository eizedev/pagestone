// The operator's settings: one table of every key with its default, the range it allows, its
// environment variable and the docs page that gives its reason. Each default has a reason and can
// be raised up to the setting's ceiling: the point past which the engine would fail rather than
// slow down. Between the two a render may be slow, but it ends with a clear error (#237). The check of what an operator set
// (check.ts) and the reference page (scripts/settings.ts writes
// docs/reference/configuration.md) are made from it, so they cannot drift apart. The
// defaults are the engine's own tables, so a default is defined once.
import { constants } from "node:buffer";
import { BLOCK_LIMITS, type BlockLimits } from "../blocks/limits.ts";
import { PRINT_BUDGET, type PrintBudget } from "../budget.ts";
import { REQUEST_BYTES } from "../data/sets.ts";
import { JOB_LIMITS, MAX_TIMEOUT_MS } from "../job.ts";
import type { RenderOptions } from "../render.ts";

/** One setting: a whole number in a range. */
export interface Setting {
  /** The key in the configuration, such as `limits.budget.pages`. */
  readonly key: string;
  /** The environment variable that sets it, made from the key by variableOf. */
  readonly variable: string;
  readonly default: number;
  readonly min: number;
  /** The most it can be: the ceiling where it is known, else a bound of the runtime or UNBOUNDED. */
  readonly max: number;
  /** Why `max` is where it is, in a few words; null for UNBOUNDED. */
  readonly maxReason: string | null;
  /**
   * Whether `max` is the setting's ceiling, past which the engine fails rather than slows down.
   * False while the ceiling is not measured yet (#237): up to `max`, a render may still run out
   * of memory.
   */
  readonly ceilingKnown: boolean;
  /** The docs page and section with the setting's reason, relative to docs/. */
  readonly docs: string;
}

/** What the settings hold once they are checked. */
export interface Settings {
  /** The most bytes of a request body, checked before it is parsed. */
  readonly requestBytes: number;
  /** The most milliseconds one render may take. */
  readonly jobTimeoutMs: number;
  readonly budget: PrintBudget;
  /**
   * Only the block limits the operator set. A template's own block limits apply where the operator
   * set none (checkBlockLimits), such as the 18 pivot columns of report-landscape, so the defaults
   * must not stand in for the rest.
   */
  readonly blockLimits: Partial<BlockLimits>;
}

/** The group every key of this table is in. */
const GROUP = "limits";

/**
 * The start of the variable of every setting here: the `PAGESTONE_` prefix, which decision 0002
 * keeps on every installation, and the group.
 */
export const VARIABLE_PREFIX = "PAGESTONE_LIMITS_";

/** The `max` of a setting that has no bound of its own: the largest whole number a check can hold. */
export const UNBOUNDED = Number.MAX_SAFE_INTEGER;

/** `limits.budget.totalImagePixels` as `PAGESTONE_LIMITS_BUDGET_TOTAL_IMAGE_PIXELS`. */
export function variableOf(key: string): string {
  if (!key.startsWith(`${GROUP}.`)) throw new RangeError(`${key} is not in the group ${GROUP}`);
  const rest = key.slice(GROUP.length + 1);
  return (
    VARIABLE_PREFIX +
    rest
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .replaceAll(".", "_")
      .toUpperCase()
  );
}

/** The top of a setting's range, why it is there, and whether it is the measured ceiling. */
interface Ceiling {
  readonly max: number;
  readonly reason: string;
  readonly known: boolean;
}

const setting = (
  key: string,
  value: number,
  min: number,
  docs: string,
  ceiling?: Ceiling,
): Setting =>
  Object.freeze({
    key,
    variable: variableOf(key),
    default: value,
    min,
    max: ceiling?.max ?? UNBOUNDED,
    maxReason: ceiling?.reason ?? null,
    ceilingKnown: ceiling?.known ?? false,
    docs,
  });

/**
 * The longest string the runtime holds. A request is decoded into one string before it is parsed,
 * so a longer request fails to decode however much memory there is. Parsing one far below it may
 * already need more memory than the server has, so it bounds the range but is not the measured
 * ceiling.
 */
const REQUEST_BOUND: Ceiling = {
  max: constants.MAX_STRING_LENGTH,
  reason: "the longest string Node.js holds, as a request is decoded into one",
  known: false,
};

/** The longest timer Node.js keeps (job.ts); a longer one would fire at once. */
const TIMEOUT_CEILING: Ceiling = {
  max: MAX_TIMEOUT_MS,
  reason: "the longest timer Node.js keeps; a longer one would fire at once",
  known: true,
};

/** Where each block limit has its reason: the limits page, or the block's own section. */
const BLOCK_DOCS: Readonly<Partial<Record<keyof BlockLimits, string>>> = {
  imageBytes: "reference/blocks.md#image",
  imagePixels: "reference/blocks.md#image",
  svgBytes: "reference/blocks.md#svg-drawing",
};

const keysOf = <T extends object>(table: T) => Object.keys(table) as (keyof T & string)[];

/**
 * Every setting, in the order the reference page lists them. A budget limit of 0 forbids what it
 * counts; a block limit needs at least 1 (docs/concepts/limits.md, "Setting the limits").
 */
export const SETTINGS: readonly Setting[] = Object.freeze([
  setting(
    `${GROUP}.requestBytes`,
    REQUEST_BYTES,
    1,
    "concepts/limits.md#the-size-of-a-request",
    REQUEST_BOUND,
  ),
  setting(
    `${GROUP}.jobTimeoutMs`,
    JOB_LIMITS.timeoutMs,
    1,
    "concepts/index.md#the-time-limit-of-a-render",
    TIMEOUT_CEILING,
  ),
  ...keysOf(PRINT_BUDGET).map((name) =>
    setting(
      `${GROUP}.budget.${name}`,
      PRINT_BUDGET[name],
      0,
      "concepts/limits.md#the-print-budget",
    ),
  ),
  ...keysOf(BLOCK_LIMITS).map((name) =>
    setting(
      `${GROUP}.block.${name}`,
      BLOCK_LIMITS[name],
      1,
      BLOCK_DOCS[name] ?? "concepts/limits.md#the-limits-of-each-block",
    ),
  ),
]);

/** Values by key, such as the checked settings of one source; a key left out takes its default. */
export type SettingValues = Readonly<Record<string, number>>;

const DEFAULTS: SettingValues = Object.freeze(
  Object.fromEntries(SETTINGS.map(({ key, default: value }) => [key, value])),
);

/**
 * The settings as the server uses them: the checked values, the defaults in place of the rest,
 * except the block limits, which hold only what was set. It checks nothing: give it only values
 * that resolveSettings (check.ts) has checked.
 */
export function settingsWith(values: SettingValues = {}): Settings {
  const all = { ...DEFAULTS, ...values };
  // every key has a value: the defaults cover the keys the values leave out
  const group = <T extends object>(prefix: string, table: T) =>
    Object.freeze(
      Object.fromEntries(keysOf(table).map((name) => [name, all[`${prefix}.${name}`]])),
    ) as { readonly [K in keyof T]: number };
  return Object.freeze({
    ...group("limits", { requestBytes: REQUEST_BYTES, jobTimeoutMs: JOB_LIMITS.timeoutMs }),
    budget: group("limits.budget", PRINT_BUDGET),
    blockLimits: Object.freeze(
      Object.fromEntries(
        keysOf(BLOCK_LIMITS)
          .filter((name) => Object.hasOwn(values, `limits.block.${name}`))
          .map((name) => [name, values[`limits.block.${name}`]]),
      ),
    ),
  });
}

/** The options of renderPdf that the settings fill. */
export function renderOptionsOf(
  settings: Settings,
): Pick<RenderOptions, "timeoutMs" | "budget" | "blockLimits"> {
  return {
    timeoutMs: settings.jobTimeoutMs,
    // the whole budget: no template sets budget limits, so there is nothing for defaults to hide
    budget: settings.budget,
    blockLimits: settings.blockLimits,
  };
}
