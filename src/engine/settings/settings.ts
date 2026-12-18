// The operator's settings: one table of every key with its default, the values it allows, its
// environment variable and the docs page that gives its reason. The limits of a render are whole
// numbers; the server's own settings (its port, address and whether it may listen without
// sign-in) are a number, a host and a yes or no; its log's settings and whether it serves its
// docs are each one of a few words; the API tokens (#34) and the OpenID Connect issuers (#35) are
// lists, set only in the configuration file, since a list does not fit a variable. The webhooks'
// key files and hosts (#36) are lists of plain names, which a variable separates. The check of
// what an operator set (check.ts) and the reference page (scripts/settings.ts writes
// docs/reference/configuration.md) are made from it, so they cannot drift apart. The defaults are
// the engine's own tables, so a default is defined once. What a ceiling is, and that none is
// measured yet (#237): the page.
import { BLOCK_LIMITS, type BlockLimits } from "../blocks/limits.ts";
import { PRINT_BUDGET, type PrintBudget } from "../budget.ts";
import { CONCURRENCY_DEFAULTS, CONCURRENCY_DOCS, type ConcurrencySettings } from "./concurrency.ts";
import { JOB_DEFAULTS, JOBS_DOCS, type JobSettings } from "./jobs.ts";
import { REQUEST_BYTES } from "../data/sets.ts";
import { JOB_LIMITS, MAX_TIMEOUT_MS } from "../job.ts";
import { BROWSER_START_TIMEOUT_MS } from "../pdf/chromium/start-limit.ts";
import type { RenderOptions } from "../render.ts";
import { FAIL_ON, type FailOn } from "../warnings.ts";
import type { IssuerEntry } from "../auth/issuers.ts";
import type { TokenEntry } from "../auth/tokens.ts";
import type {
  ChoiceSetting,
  IntegerSetting,
  NamesSetting,
  Setting,
  SettingValue,
} from "./kinds.ts";
import {
  MAX_ALLOWED_HOSTS,
  MAX_KEY_FILES,
  WEBHOOK_DEFAULTS,
  WEBHOOK_DOCS,
  type WebhookSettings,
} from "./webhooks.ts";

export type { IntegerSetting, Setting, SettingValue } from "./kinds.ts";

/** What the settings hold once they are checked. */
export interface Settings {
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
  /** The webhooks of the jobs (#36). */
  readonly webhooks: WebhookSettings;
  /** How every render answers what it prints (#330). */
  readonly render: RenderSettings;
}

/** How every render answers what it prints: from which level it fails (warnings.ts). */
interface RenderSettings {
  readonly failOn: FailOn;
}

/** A render prints with warnings until the operator says otherwise. */
const RENDER_DEFAULTS: RenderSettings = { failOn: "critical" };

/**
 * How the REST server signs callers in (docs/reference/tokens.md). It has sign-in once tokens or
 * issuers are set, even as an empty list, which lets no caller in.
 */
interface AuthSettings {
  /** The static API tokens, or null when none are set. */
  readonly tokens: readonly TokenEntry[] | null;
  /** The OpenID Connect issuers whose access tokens sign in, or null when none are set. */
  readonly issuers: readonly IssuerEntry[] | null;
  /** Plain http to an issuer on a loopback address: for a test issuer only. */
  readonly allowInsecureIssuers: boolean;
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
  /** The address callers reach the server at, for the status address in a webhook; empty for none. */
  readonly publicUrl: string;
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
  webhooks: "PAGESTONE_WEBHOOKS_",
  render: "PAGESTONE_RENDER_",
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
  publicUrl: "",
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

/** The list `auth.<kind>` of the sign-in, set only in the file. */
const list = (kind: "tokens" | "issuers", docs: string): Setting =>
  Object.freeze({ kind, key: `auth.${kind}`, variable: null, default: null, docs });

/** Where each block limit has its reason: the limits page, or the block's own section. */
const BLOCK_DOCS: Readonly<Partial<Record<keyof BlockLimits, string>>> = {
  imageBytes: "reference/blocks.md#image",
  imagePixels: "reference/blocks.md#image",
  svgBytes: "reference/blocks.md#svg-drawing",
};

/** A setting `key` that is a list of `of`, at most `max` of them, empty by default. */
const names = (key: string, of: NamesSetting["of"], max: number): NamesSetting =>
  Object.freeze({
    kind: "names",
    key,
    variable: variableOf(key),
    default: Object.freeze([]),
    of,
    max,
    docs: WEBHOOK_DOCS,
  });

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
  setting(
    `${GROUP}.browserStartMs`,
    BROWSER_START_TIMEOUT_MS,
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
  Object.freeze({
    kind: "url",
    key: "server.publicUrl",
    variable: variableOf("server.publicUrl"),
    default: "",
    docs: WEBHOOK_DOCS,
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
  choice(
    "render.failOn",
    FAIL_ON,
    RENDER_DEFAULTS.failOn,
    "reference/problems.md#failing-on-warnings",
  ),
  Object.freeze({
    kind: "boolean",
    key: "webhooks.enabled",
    variable: variableOf("webhooks.enabled"),
    default: WEBHOOK_DEFAULTS.enabled,
    docs: WEBHOOK_DOCS,
  }),
  names("webhooks.keyFiles", "path", MAX_KEY_FILES),
  names("webhooks.allowedHosts", "host", MAX_ALLOWED_HOSTS),
  list("tokens", "reference/tokens.md"),
  list("issuers", "reference/tokens.md#openid-connect"),
  Object.freeze({
    kind: "boolean",
    key: "auth.allowInsecureIssuers",
    variable: null,
    default: false,
    docs: "reference/tokens.md#a-test-issuer",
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
    ...group("limits", {
      requestBytes: REQUEST_BYTES,
      jobTimeoutMs: JOB_LIMITS.timeoutMs,
      browserStartMs: BROWSER_START_TIMEOUT_MS,
    }),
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
    webhooks: group("webhooks", WEBHOOK_DEFAULTS),
    render: group("render", RENDER_DEFAULTS),
    auth: Object.freeze({
      tokens: (values["auth.tokens"] as readonly TokenEntry[] | undefined) ?? null,
      issuers: (values["auth.issuers"] as readonly IssuerEntry[] | undefined) ?? null,
      allowInsecureIssuers: all["auth.allowInsecureIssuers"] as boolean,
    }),
  });
}

/** The options of renderPdf that the settings fill. */
export function renderOptionsOf(
  settings: Settings,
): Pick<RenderOptions, "timeoutMs" | "budget" | "blockLimits" | "failOn"> {
  return {
    timeoutMs: settings.jobTimeoutMs,
    failOn: settings.render.failOn,
    // the whole budget: no template sets budget limits, so there is nothing for defaults to hide
    budget: settings.budget,
    blockLimits: settings.blockLimits,
  };
}
