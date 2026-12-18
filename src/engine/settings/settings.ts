// The operator's settings: one table of every key with its default, the values it allows, its
// environment variable and the docs page that gives its reason. The limits of a render are whole
// numbers; the server's own settings (its port, address and whether it may listen without
// sign-in) are a number, a host and a yes or no; its log's settings and whether it serves its
// docs are each one of a few words; the API tokens (#34) are a list, set only in the configuration
// file, since a list does not fit a variable. The check of what an operator set (check.ts) and the
// reference page (scripts/settings.ts writes docs/reference/configuration.md) are made from it, so
// they cannot drift apart. The defaults are the engine's own tables, so a default is defined once.
// What a ceiling is, and that none is measured yet (#237): the page.
import { isIP } from "node:net";
import { isAbsolute } from "node:path";
import { BLOCK_LIMITS, type BlockLimits } from "../blocks/limits.ts";
import { PRINT_BUDGET, type PrintBudget } from "../budget.ts";
import { REQUEST_BYTES } from "../data/sets.ts";
import { JOB_LIMITS, MAX_TIMEOUT_MS } from "../job.ts";
import type { RenderOptions } from "../render.ts";
import type { TokenEntry } from "../auth/tokens.ts";

/** What every setting has, whatever its kind. */
interface SettingBase {
  /** The key in the configuration, such as `limits.budget.pages`. */
  readonly key: string;
  /**
   * The environment variable that sets it, made from the key by variableOf; null for a setting
   * set only in the configuration file.
   */
  readonly variable: string | null;
  /** The docs page and section with the setting's reason, relative to docs/. */
  readonly docs: string;
}

/** A setting that is a whole number in a range, such as every limit. */
export interface IntegerSetting extends SettingBase {
  readonly kind: "integer";
  readonly variable: string;
  readonly default: number;
  readonly min: number;
  /**
   * The most it can be: where the engine refuses a larger value, else UNBOUNDED, where only the
   * check's own rule of a safe integer holds. It is not a measured ceiling (#237).
   */
  readonly max: number;
  /** Why the engine refuses a value above `max`, in a few words; null for UNBOUNDED. */
  readonly maxReason: string | null;
}

/** A setting that is true or false. */
interface BooleanSetting extends SettingBase {
  readonly kind: "boolean";
  readonly variable: string;
  readonly default: boolean;
}

/** A setting that names a host to listen on: an IP address or a host name. */
interface HostSetting extends SettingBase {
  readonly kind: "host";
  readonly variable: string;
  readonly default: string;
}

/** The list of static API tokens: only in the file, and without a default, which means no sign-in. */
interface TokensSetting extends SettingBase {
  readonly kind: "tokens";
  readonly variable: null;
  readonly default: null;
}

/**
 * A setting that names a folder by its absolute path. Its default is empty: the server then makes
 * a new folder under the system's temporary folder at each start.
 */
interface FolderSetting extends SettingBase {
  readonly kind: "folder";
  readonly variable: string;
  readonly default: "";
}

/** A setting that is one of a few words, such as the log's level. */
interface ChoiceSetting extends SettingBase {
  readonly kind: "choice";
  readonly variable: string;
  readonly default: string;
  readonly values: readonly string[];
}

export type Setting =
  IntegerSetting | BooleanSetting | HostSetting | FolderSetting | ChoiceSetting | TokensSetting;

/** The value of a setting, of its kind. */
export type SettingValue = number | boolean | string | readonly TokenEntry[];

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
  /** How many renders the REST server runs at once, and how many may wait (#33). */
  readonly concurrency: ConcurrencySettings;
  /** How the REST server listens. */
  readonly server: ServerSettings;
  /** The jobs of the REST server (#32). */
  readonly jobs: JobSettings;
  /** What the REST server logs, and how. */
  readonly log: LogSettings;
  /** Whether the REST server serves the docs of the container image (#38). */
  readonly docs: DocsSettings;
  /** How the REST server signs callers in. */
  readonly auth: AuthSettings;
}

/** How the REST server signs callers in (docs/reference/tokens.md). */
interface AuthSettings {
  /**
   * The static API tokens, or null when none are set: the server then has no sign-in. An empty
   * list is sign-in without a token, so every route but the open ones answers 401.
   */
  readonly tokens: readonly TokenEntry[] | null;
}

/** The jobs of the REST server: their time, how long a result is kept, and where, and how many. */
export interface JobSettings {
  /** The most milliseconds one job may render, from the moment it starts. */
  readonly timeoutMs: number;
  /** How long a finished job and its PDF are kept, from the moment it finished. */
  readonly ttlMs: number;
  /** The folder of the PDFs, absolute; empty for one under the system's temporary folder. */
  readonly dir: string;
  /** Jobs that wait for a place to render. */
  readonly maxQueued: number;
  /** The bytes of all stored PDFs together. */
  readonly maxStoredBytes: number;
  /** Jobs one owner holds at a time, whatever their state. */
  readonly maxPerOwner: number;
}

/** How many renders the REST server runs at once, and how many requests may wait for one. */
export interface ConcurrencySettings {
  /** Renders at the same time; 0 for as many as fit in the container (capacity.ts). */
  readonly slots: number;
  /** Requests with a connection that may wait for a slot. */
  readonly waitList: number;
  /** How many of those may come from one caller. */
  readonly waitPerCaller: number;
}

/** How the REST server listens: its port and address, and whether it may go without sign-in. */
export interface ServerSettings {
  readonly port: number;
  readonly host: string;
  /**
   * Whether the server may listen on an address beyond loopback without sign-in: anyone who
   * reaches the address can then render reports with the server's time and memory.
   */
  readonly allowUnauthenticated: boolean;
}

/** The levels of `log.level`, least to most severe; `off` writes nothing. */
const LOG_LEVELS = Object.freeze(["debug", "info", "warn", "error", "off"] as const);

/** The formats of `log.format`: `auto` is text on a terminal and JSON otherwise. */
const LOG_FORMATS = Object.freeze(["auto", "text", "json"] as const);

/** The values of `log.address`: whether a request's line names the client's address. */
const LOG_ADDRESS = Object.freeze(["on", "off"] as const);

/** What the REST server logs, and how (docs/reference/operations.md). */
export interface LogSettings {
  readonly level: (typeof LOG_LEVELS)[number];
  readonly format: (typeof LOG_FORMATS)[number];
  readonly address: (typeof LOG_ADDRESS)[number];
}

/**
 * The values of `docs.serve`: `auto` serves the docs while the operator keeps the name Pagestone,
 * since the pages name it throughout, and not once `branding.name` is set (decision on #38).
 */
const DOCS_SERVE = Object.freeze(["auto", "on", "off"] as const);

/** Whether the REST server serves the docs that come with it (docs/reference/rest-api.md). */
export interface DocsSettings {
  readonly serve: (typeof DOCS_SERVE)[number];
}

/** The group of the limits of a render. */
const GROUP = "limits";

/**
 * The start of the variable of every setting of each group: the `PAGESTONE_` prefix, which
 * decision 0002 keeps on every installation, and the group.
 */
export const VARIABLE_PREFIXES: Readonly<Record<string, string>> = Object.freeze({
  limits: "PAGESTONE_LIMITS_",
  server: "PAGESTONE_SERVER_",
  jobs: "PAGESTONE_JOBS_",
  log: "PAGESTONE_LOG_",
  docs: "PAGESTONE_DOCS_",
});

/**
 * The start of a variable of a group set only in the file: such a variable is a problem that
 * says so, rather than a setting that is quietly not read.
 */
export const FILE_ONLY_PREFIXES: readonly string[] = Object.freeze(["PAGESTONE_AUTH_"]);

/** The `max` of a setting that has no bound of its own: the largest whole number a check can hold. */
export const UNBOUNDED = Number.MAX_SAFE_INTEGER;

/** `limits.budget.totalImagePixels` as `PAGESTONE_LIMITS_BUDGET_TOTAL_IMAGE_PIXELS`. */
export function variableOf(key: string): string {
  const [group = "", ...parts] = key.split(".");
  const prefix = Object.hasOwn(VARIABLE_PREFIXES, group) ? VARIABLE_PREFIXES[group] : undefined;
  if (prefix === undefined || parts.length === 0) throw new RangeError(`${key} is in no group`);
  const rest = parts.join(".");
  return (
    prefix +
    rest
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .replaceAll(".", "_")
      .toUpperCase()
  );
}

/** The top of a setting's range where the engine refuses a larger value, and why. */
interface Bound {
  readonly max: number;
  readonly reason: string;
}

const setting = (
  key: string,
  value: number,
  min: number,
  docs: string,
  bound?: Bound,
): IntegerSetting =>
  Object.freeze({
    kind: "integer",
    key,
    variable: variableOf(key),
    default: value,
    min,
    max: bound?.max ?? UNBOUNDED,
    maxReason: bound?.reason ?? null,
    docs,
  });

/** The longest timer Node.js keeps (job.ts): checkTimeout refuses a longer one. */
const TIMEOUT_BOUND: Bound = {
  max: MAX_TIMEOUT_MS,
  reason: "the longest timer Node.js keeps",
};

/**
 * How the REST server listens without a setting: on loopback only, so nothing beyond the machine
 * reaches a server without sign-in, at 8080, the usual port of a web service besides 80 (#31).
 */
const SERVER_DEFAULTS: ServerSettings = {
  port: 8080,
  host: "127.0.0.1",
  allowUnauthenticated: false,
};

/** The highest TCP port. */
const PORT_BOUND: Bound = { max: 65_535, reason: "the highest TCP port" };

/** Where the server's settings are explained. */
const SERVER_DOCS = "reference/rest-api.md#where-it-listens";

/**
 * The log of a server that sets none: every request and change at `info`, as text on a terminal
 * and JSON otherwise, the same settings and defaults as pivotkit's, so one collector reads both.
 */
const LOG_DEFAULTS: LogSettings = { level: "info", format: "auto", address: "on" };

/** Where the log's settings are explained. */
const LOG_DOCS = "reference/operations.md#settings";

/** The docs of a server that sets nothing: served while the name is Pagestone's. */
const DOCS_DEFAULTS: DocsSettings = { serve: "auto" };

/** A setting `key` that is one of `values`, explained at `docs`. */
const choice = (
  key: string,
  values: readonly string[],
  value: string,
  docs: string,
): ChoiceSetting =>
  Object.freeze({ kind: "choice", key, variable: variableOf(key), default: value, values, docs });

/** The longest host name DNS allows. */
const HOST_LENGTH = 253;

/** Whether `value` names a host: an IP address, or a host name of letters, digits, hyphens and dots. */
export function isHost(value: string): boolean {
  if (isIP(value) !== 0) return true;
  return (
    value.length <= HOST_LENGTH &&
    /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*$/i.test(value)
  );
}

/**
 * The jobs of the REST server without a setting (docs/reference/rest-api.md, "Jobs"; the
 * measurement behind them: docs/reference/operations.md#capacity). A job is for a report too slow
 * for a waiting connection, so it gets five times the 60 s of a synchronous render. A result is
 * kept one hour (#32). The counts bound what grows with the jobs: a waiting job holds its request
 * in memory, up to limits.requestBytes, and the stored PDFs take 256 MiB at most, room for one PDF
 * at the limit of the PDF check. In the container image they are in its temporary folder, which
 * is memory, so they count against the container's memory limit.
 */
const JOB_DEFAULTS: JobSettings = {
  timeoutMs: 5 * JOB_LIMITS.timeoutMs,
  ttlMs: 60 * 60 * 1000,
  dir: "",
  maxQueued: 20,
  maxStoredBytes: 256 * 1024 * 1024,
  maxPerOwner: 10,
};

/** Where the jobs' settings are explained. */
const JOBS_DOCS = "reference/rest-api.md#jobs";

/** The longest path most file systems take (PATH_MAX on Linux). */
const PATH_LENGTH = 4096;

/** Whether `value` is the absolute path of a folder, without a control character. */
export function isFolder(value: string): boolean {
  // eslint-disable-next-line no-control-regex -- a control character is what is refused
  return value.length <= PATH_LENGTH && isAbsolute(value) && !/[\u0000-\u001f\u007f]/.test(value);
}

/**
 * The concurrency of the REST server without a setting: the slots that fit in the container, and
 * a short wait list (docs/reference/operations.md#capacity). A waiting request holds its body in
 * memory, up to limits.requestBytes, so the list stays short; a caller who meets its end learns
 * at once when to come back.
 */
const CONCURRENCY_DEFAULTS: ConcurrencySettings = { slots: 0, waitList: 4, waitPerCaller: 2 };

/** Where the concurrency settings are explained. */
const CONCURRENCY_DOCS = "reference/operations.md#capacity";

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
  setting(`${GROUP}.requestBytes`, REQUEST_BYTES, 1, "concepts/limits.md#the-size-of-a-request"),
  setting(
    `${GROUP}.jobTimeoutMs`,
    JOB_LIMITS.timeoutMs,
    1,
    "concepts/index.md#the-time-limit-of-a-render",
    TIMEOUT_BOUND,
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
  setting(`${GROUP}.concurrency.slots`, CONCURRENCY_DEFAULTS.slots, 0, CONCURRENCY_DOCS),
  setting(`${GROUP}.concurrency.waitList`, CONCURRENCY_DEFAULTS.waitList, 0, CONCURRENCY_DOCS),
  setting(
    `${GROUP}.concurrency.waitPerCaller`,
    CONCURRENCY_DEFAULTS.waitPerCaller,
    1,
    CONCURRENCY_DOCS,
  ),
  setting("server.port", SERVER_DEFAULTS.port, 1, SERVER_DOCS, PORT_BOUND),
  Object.freeze({
    kind: "host",
    key: "server.host",
    variable: variableOf("server.host"),
    default: SERVER_DEFAULTS.host,
    docs: SERVER_DOCS,
  }),
  Object.freeze({
    kind: "boolean",
    key: "server.allowUnauthenticated",
    variable: variableOf("server.allowUnauthenticated"),
    default: SERVER_DEFAULTS.allowUnauthenticated,
    docs: SERVER_DOCS,
  }),
  setting("jobs.timeoutMs", JOB_DEFAULTS.timeoutMs, 1, JOBS_DOCS, TIMEOUT_BOUND),
  setting("jobs.ttlMs", JOB_DEFAULTS.ttlMs, 1, JOBS_DOCS, TIMEOUT_BOUND),
  Object.freeze({
    kind: "folder",
    key: "jobs.dir",
    variable: variableOf("jobs.dir"),
    default: "",
    docs: JOBS_DOCS,
  }),
  setting("jobs.maxQueued", JOB_DEFAULTS.maxQueued, 1, JOBS_DOCS),
  setting("jobs.maxStoredBytes", JOB_DEFAULTS.maxStoredBytes, 1, JOBS_DOCS),
  setting("jobs.maxPerOwner", JOB_DEFAULTS.maxPerOwner, 1, JOBS_DOCS),
  choice("log.level", LOG_LEVELS, LOG_DEFAULTS.level, LOG_DOCS),
  choice("log.format", LOG_FORMATS, LOG_DEFAULTS.format, LOG_DOCS),
  choice("log.address", LOG_ADDRESS, LOG_DEFAULTS.address, LOG_DOCS),
  choice("docs.serve", DOCS_SERVE, DOCS_DEFAULTS.serve, "reference/rest-api.md#the-docs"),
  Object.freeze({
    kind: "tokens",
    key: "auth.tokens",
    variable: null,
    default: null,
    docs: "reference/tokens.md",
  }),
]);

/** Values by key, such as the checked settings of one source; a key left out takes its default. */
export type SettingValues = Readonly<Record<string, SettingValue>>;

const DEFAULTS: SettingValues = Object.freeze(
  Object.fromEntries(
    SETTINGS.flatMap(({ key, default: value }) => (value === null ? [] : [[key, value]])),
  ),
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
    ) as { readonly [K in keyof T]: T[K] };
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
    concurrency: group("limits.concurrency", CONCURRENCY_DEFAULTS),
    server: group("server", SERVER_DEFAULTS),
    jobs: group("jobs", JOB_DEFAULTS),
    log: group("log", LOG_DEFAULTS),
    docs: group("docs", DOCS_DEFAULTS),
    auth: Object.freeze({
      tokens: (values["auth.tokens"] as readonly TokenEntry[] | undefined) ?? null,
    }),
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
