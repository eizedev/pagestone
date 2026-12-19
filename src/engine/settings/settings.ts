// The operator's settings: one table of every key with its default, the values it allows, its
// environment variable and the docs page that gives its reason. The limits of a render are whole
// numbers; the server's own settings (its port, address and whether it may listen without
// sign-in) are a number, a host and a yes or no; its log's settings and whether it serves its
// docs are each one of a few words; the API tokens (#34) and the OpenID Connect issuers (#35) are
// lists, set only in the configuration file, since a list does not fit a variable. The webhooks'
// key files and hosts (#36) are lists of plain names, which a variable separates. The check of
// what an operator set (check.ts) and the reference page (scripts/settings.ts writes
// docs/reference/configuration.md) are made from it, so they cannot drift apart. The defaults are
// the engine's own tables, so a default is defined once. The measured ceilings of the limits are
// ceilings.ts's.
import { BLOCK_LIMITS, type BlockLimits } from "../blocks/limits.ts";
import { PRINT_BUDGET, type PrintBudget } from "../budget.ts";
import { CONCURRENCY_DEFAULTS, CONCURRENCY_DOCS, type ConcurrencySettings } from "./concurrency.ts";
import { JOB_DEFAULTS, JOBS_DOCS, type JobSettings } from "./jobs.ts";
import { CONNECTIONS_DOCS, SERVER_DEFAULTS, SERVER_DOCS, type ServerSettings } from "./server.ts";
import {
  LOG_ADDRESS,
  LOG_DEFAULTS,
  LOG_DOCS,
  LOG_FORMATS,
  LOG_LEVELS,
  type LogSettings,
} from "./log.ts";
import { CHART_LIMITS, type ChartLimits } from "../charts/limits.ts";
import { DATA_LIMITS, type DataLimits } from "../data/limits.ts";
import { REQUEST_BYTES, REQUEST_DATA_LIMITS, type RequestDataLimits } from "../data/sets.ts";
import { DIAGRAM_LIMITS, type DiagramLimits } from "../diagram/limits.ts";
import { TEXT_LIMITS, type TextLimits } from "../text/limits.ts";
import { JOB_LIMITS } from "../job.ts";
import { BROWSER_START_TIMEOUT_MS } from "../pdf/chromium/start-limit.ts";
import type { RenderOptions } from "../render.ts";
import type { ValidateOptions } from "../schema/data-checks.ts";
import { FAIL_ON } from "../warnings.ts";
import { NAMES_DOCS, RENDER_DEFAULTS, RENDER_DOCS, type RenderSettings } from "./render.ts";
import { BROWSER_DEFAULTS, BROWSER_DOCS, SANDBOX_DOCS, type BrowserSettings } from "./browser.ts";
import { SANDBOX_LEVELS } from "../pdf/chromium/sandbox-level.ts";
import type { ChromiumEngineOptions } from "../pdf/chromium/engine.ts";
import type { IssuerEntry } from "../auth/issuers.ts";
import type { TokenEntry } from "../auth/tokens.ts";
import {
  choice,
  flag,
  list,
  names,
  PORT_BOUND,
  setting,
  TIMEOUT_BOUND,
  variableOf,
} from "./define.ts";
import { CEILINGS, type CeilingKey } from "./ceilings.ts";
import type { Setting, SettingValue } from "./kinds.ts";
import {
  MAX_ALLOWED_HOSTS,
  MAX_KEY_FILES,
  WEBHOOK_DEFAULTS,
  WEBHOOK_DOCS,
  type WebhookSettings,
} from "./webhooks.ts";

export type { IntegerSetting, Setting, SettingValue } from "./kinds.ts";
export type { ServerSettings } from "./server.ts";
export type { LogSettings } from "./log.ts";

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
  /**
   * Whether a missing print browser is installed without asking (decision 0007), and the layers of
   * its sandbox it needs (decision 0008).
   */
  readonly browser: BrowserSettings;
}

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

/** Where the limits of a data set and of all data sets of a request have their reasons. */
const DATA_DOCS = "concepts/data.md#limits";

/** The docs of a server that sets nothing: served while the name is Pagestone's. */
const DOCS_DEFAULTS: DocsSettings = { serve: "auto" };

/** Where each block limit has its reason: the limits page, or the block's own section. */
const BLOCK_DOCS: Readonly<Partial<Record<keyof BlockLimits, string>>> = {
  imageBytes: "reference/blocks.md#image",
  imagePixels: "reference/blocks.md#image",
  svgBytes: "reference/blocks.md#svg-drawing",
};

const keysOf = <T extends object>(table: T) => Object.keys(table) as (keyof T & string)[];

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
    CEILINGS["limits.requestBytes"],
  ),
  setting(
    `${GROUP}.jobTimeoutMs`,
    JOB_LIMITS.timeoutMs,
    1,
    "concepts/index.md#the-time-limit-of-a-render",
    CEILINGS["limits.jobTimeoutMs"],
  ),
  setting(
    `${GROUP}.browserStartMs`,
    BROWSER_START_TIMEOUT_MS,
    1,
    "concepts/index.md#the-time-limit-of-a-render",
    CEILINGS["limits.browserStartMs"],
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
  ...keysOf(CONCURRENCY_DEFAULTS).map((name) =>
    setting(
      `${GROUP}.concurrency.${name}`,
      CONCURRENCY_DEFAULTS[name],
      // 0 slots for as many as fit in the container, a wait list of 0 for none; a caller may wait once
      name === "waitPerCaller" ? 1 : 0,
      CONCURRENCY_DOCS,
      CEILINGS[`${GROUP}.concurrency.${name}`],
    ),
  ),
  setting("server.port", SERVER_DEFAULTS.port, 1, SERVER_DOCS, PORT_BOUND),
  Object.freeze({
    kind: "host",
    key: "server.host",
    variable: variableOf("server.host"),
    default: SERVER_DEFAULTS.host,
    docs: SERVER_DOCS,
  }),
  flag(
    "server.allowUnauthenticated",
    SERVER_DEFAULTS.allowUnauthenticated,
    "reference/rest-api.md#running-without-sign-in",
  ),
  flag(
    "server.allowUnauthenticatedSetuid",
    SERVER_DEFAULTS.allowUnauthenticatedSetuid,
    "reference/rest-api.md#running-without-sign-in",
  ),
  Object.freeze({
    kind: "url",
    key: "server.publicUrl",
    variable: variableOf("server.publicUrl"),
    default: "",
    docs: SERVER_DOCS,
  }),
  names("server.allowedHosts", "host", MAX_ALLOWED_HOSTS, "reference/rest-api.md#host-and-origin"),
  choice(
    "server.startPage",
    ["on", "off"],
    SERVER_DEFAULTS.startPage,
    "reference/mcp.md#the-start-page",
  ),
  ...(["headersTimeoutMs", "requestTimeoutMs"] as const).map((name) =>
    setting(`server.${name}`, SERVER_DEFAULTS[name], 1, CONNECTIONS_DOCS),
  ),
  setting("server.maxConnections", SERVER_DEFAULTS.maxConnections, 1, CONNECTIONS_DOCS),
  setting("jobs.timeoutMs", JOB_DEFAULTS.timeoutMs, 1, JOBS_DOCS, CEILINGS["jobs.timeoutMs"]),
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
  setting("jobs.maxLinkedPerOwner", JOB_DEFAULTS.maxLinkedPerOwner, 1, "reference/mcp.md#the-pdf"),
  choice("log.level", LOG_LEVELS, LOG_DEFAULTS.level, LOG_DOCS),
  choice("log.format", LOG_FORMATS, LOG_DEFAULTS.format, LOG_DOCS),
  choice("log.address", LOG_ADDRESS, LOG_DEFAULTS.address, LOG_DOCS),
  choice("docs.serve", DOCS_SERVE, DOCS_DEFAULTS.serve, "reference/rest-api.md#the-docs"),
  choice("render.failOn", FAIL_ON, RENDER_DEFAULTS.failOn, RENDER_DOCS),
  flag("render.namesInProblems", RENDER_DEFAULTS.namesInProblems, NAMES_DOCS),
  flag("browser.autoInstall", BROWSER_DEFAULTS.autoInstall, BROWSER_DOCS),
  choice("browser.sandbox", SANDBOX_LEVELS, BROWSER_DEFAULTS.sandbox, SANDBOX_DOCS),
  flag("webhooks.enabled", WEBHOOK_DEFAULTS.enabled, WEBHOOK_DOCS),
  names("webhooks.keyFiles", "path", MAX_KEY_FILES),
  names("webhooks.allowedHosts", "host", MAX_ALLOWED_HOSTS),
  list("tokens", "reference/tokens.md"),
  list("issuers", "reference/tokens.md#openid-connect"),
  flag("auth.allowInsecureIssuers", false, "reference/tokens.md#a-test-issuer", null),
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
    dataLimits: group("limits.data", DATA_LIMITS),
    requestDataLimits: Object.freeze({
      bytes: all[totalKey("bytes")] as number,
      cells: all[totalKey("cells")] as number,
    }),
    textLimits: group("limits.text", TEXT_LIMITS),
    diagramLimits: group("limits.diagram", DIAGRAM_LIMITS),
    chartLimits: group("limits.chart", CHART_LIMITS),
    concurrency: group("limits.concurrency", CONCURRENCY_DEFAULTS),
    server: group("server", SERVER_DEFAULTS),
    jobs: group("jobs", JOB_DEFAULTS),
    log: group("log", LOG_DEFAULTS),
    docs: group("docs", DOCS_DEFAULTS),
    webhooks: group("webhooks", WEBHOOK_DEFAULTS),
    render: group("render", RENDER_DEFAULTS),
    browser: group("browser", BROWSER_DEFAULTS),
    auth: Object.freeze({
      tokens: (values["auth.tokens"] as readonly TokenEntry[] | undefined) ?? null,
      issuers: (values["auth.issuers"] as readonly IssuerEntry[] | undefined) ?? null,
      allowInsecureIssuers: all["auth.allowInsecureIssuers"] as boolean,
    }),
  });
}

/** The options of validateRequest that the settings fill: whether a problem names names. */
export function validateOptionsOf(settings: Settings): ValidateOptions {
  return { namesInProblems: settings.render.namesInProblems };
}

/**
 * The options of createChromiumEngine that the settings fill: its start limit and its sandbox, and
 * where a caller without a ready line hears of a sandbox its level cannot vouch for.
 */
export function chromiumOptionsOf(
  settings: Settings,
  onSandboxWarning?: (warning: string) => void,
): Pick<ChromiumEngineOptions, "startTimeoutMs" | "sandbox" | "onSandboxWarning"> {
  const options = { startTimeoutMs: settings.browserStartMs, sandbox: settings.browser.sandbox };
  return onSandboxWarning === undefined ? options : { ...options, onSandboxWarning };
}

/** The options of renderPdf that the settings fill. */
export function renderOptionsOf(
  settings: Settings,
): Pick<
  RenderOptions,
  | "timeoutMs"
  | "budget"
  | "blockLimits"
  | "dataLimits"
  | "requestDataLimits"
  | "textLimits"
  | "diagramLimits"
  | "chartLimits"
  | "failOn"
  | "namesInProblems"
> {
  return {
    timeoutMs: settings.jobTimeoutMs,
    failOn: settings.render.failOn,
    namesInProblems: settings.render.namesInProblems,
    // the whole budget: no template sets budget limits, so there is nothing for defaults to hide
    budget: settings.budget,
    blockLimits: settings.blockLimits,
    dataLimits: settings.dataLimits,
    requestDataLimits: settings.requestDataLimits,
    textLimits: settings.textLimits,
    diagramLimits: settings.diagramLimits,
    chartLimits: settings.chartLimits,
  };
}
