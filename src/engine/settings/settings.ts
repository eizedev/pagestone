// The operator's settings: one table of every key with its default, the values it allows, its
// environment variable and the docs page that gives its reason. The limits of a render are whole
// numbers; the server's own settings (its port, address and whether it may listen without
// sign-in) are a number, a host and a yes or no; its log's settings and whether it serves its
// docs are each one of a few words; the API tokens (#34) and the OpenID Connect issuers (#35) are
// lists, set only in the configuration file, since a list does not fit a variable. The webhooks'
// key files and hosts (#36) are lists of plain names, which a variable separates. The branding and
// the operator's locale defaults are lines of text, each under the rule of its own. The folder of
// the operator's own templates and the one of the reports are paths, whose files loadSettings
// (folders.ts) reads. The check of
// what an operator set (check.ts) and the reference page (scripts/settings.ts writes
// docs/reference/configuration.md) are made from it, so they cannot drift apart. The defaults are
// the engine's own tables, so a default is defined once. The limits of a render are limits.ts's,
// their measured ceilings ceilings.ts's; the branding is branding.ts's, the locale locale.ts's.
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
  groupOf,
  keysOf,
  list,
  names,
  PORT_BOUND,
  setting,
  TIMEOUT_BOUND,
  variableOf,
} from "./define.ts";
import { CEILINGS } from "./ceilings.ts";
import { LIMIT_SETTINGS, renderLimitsOf, type RenderLimits } from "./limits.ts";
import type { Setting, SettingValue } from "./kinds.ts";
import { BRANDING_SETTINGS, brandingOf } from "./branding.ts";
import { LOCALE_SETTINGS, localeOf } from "./locale.ts";
import type { Branding } from "../branding.ts";
import type { LocaleSettings } from "../locale/resolve.ts";
import { storedReport, type StoredReports } from "../reports/stored.ts";
import type { BrokenEntry } from "../util/operator-folder.ts";
import type { Catalogue } from "../templates/catalogue.ts";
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
export interface Settings extends RenderLimits {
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
  /** The name, links and texts people see in place of Pagestone's (decision 0002). */
  readonly branding: Branding;
  /** The operator's locale defaults: only the fields that were set. A request's come first. */
  readonly locale: LocaleSettings;
  /** How the REST server signs callers in. */
  readonly auth: AuthSettings;
  /** The webhooks of the jobs (#36). */
  readonly webhooks: WebhookSettings;
  /** The operator's own templates, beside the built-in ones. */
  readonly templates: TemplateSettings;
  /** The operator's reports, which a request may name. */
  readonly reports: ReportSettings;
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
 * The values of `docs.serve`: `auto` serves the docs while the branding keeps the name Pagestone,
 * since the pages name it throughout, and not under another name (decision on #38).
 */
const DOCS_SERVE = Object.freeze(["auto", "on", "off"] as const);

/** Whether the REST server serves the docs that come with it (docs/reference/rest-api.md). */
export interface DocsSettings {
  readonly serve: (typeof DOCS_SERVE)[number];
}

/** The docs of a server that sets nothing: served while the name is Pagestone's. */
const DOCS_DEFAULTS: DocsSettings = { serve: "auto" };

/** The operator's own templates (docs/concepts/templates.md#your-own-templates). */
export interface TemplateSettings {
  /** The folder of the operator's templates, made absolute by the check; empty for none. */
  readonly dir: string;
  /**
   * The built-in templates and those of `dir`, once loadSettings (folders.ts) has read them;
   * undefined before, and renderOptionsOf refuses settings with a folder it has not read.
   */
  readonly catalogue: Catalogue | undefined;
  /** The templates of `dir` that cannot be used: each stops only the requests that use it. */
  readonly broken: readonly BrokenEntry[];
}

/** The operator's reports (docs/concepts/reports.md). */
interface ReportSettings {
  /** The folder of the reports, made absolute by the check; empty for none. */
  readonly dir: string;
  /** The reports of `dir`, once loadSettings has read them, as TemplateSettings.catalogue. */
  readonly stored: StoredReports | undefined;
  /** The files of `dir` that are no reports: each stops only the requests that name it. */
  readonly broken: readonly BrokenEntry[];
}

/** Where templates.dir has its reason. */
const TEMPLATES_DOCS = "concepts/templates.md#your-own-templates";

/** Every setting, in the order the reference page lists them. */
export const SETTINGS: readonly Setting[] = Object.freeze([
  ...LIMIT_SETTINGS,
  ...keysOf(CONCURRENCY_DEFAULTS).map((name) =>
    setting(
      `limits.concurrency.${name}`,
      CONCURRENCY_DEFAULTS[name],
      // 0 slots for as many as fit in the container, a wait list of 0 for none; a caller may wait once
      name === "waitPerCaller" ? 1 : 0,
      CONCURRENCY_DOCS,
      CEILINGS[`limits.concurrency.${name}`],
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
  choice(
    "server.examples",
    ["on", "off"],
    SERVER_DEFAULTS.examples,
    "reference/mcp.md#examples-on-the-start-page",
  ),
  ...(["headersTimeoutMs", "requestTimeoutMs", "stallTimeoutMs"] as const).map((name) =>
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
    unset: "a new folder under the system's temporary folder at each start",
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
  ...BRANDING_SETTINGS,
  choice("render.failOn", FAIL_ON, RENDER_DEFAULTS.failOn, RENDER_DOCS),
  flag("render.namesInProblems", RENDER_DEFAULTS.namesInProblems, NAMES_DOCS),
  ...LOCALE_SETTINGS,
  Object.freeze({
    kind: "folder",
    key: "templates.dir",
    variable: variableOf("templates.dir"),
    default: "",
    unset: "none: only the built-in templates",
    docs: TEMPLATES_DOCS,
  }),
  Object.freeze({
    kind: "folder",
    key: "reports.dir",
    variable: variableOf("reports.dir"),
    default: "",
    unset: "none: every request sends its whole report",
    docs: "concepts/reports.md#the-folder",
  }),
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
 * except the block limits and the locale, which hold only what was set. It checks nothing: give it
 * only values that resolveSettings (check.ts) has checked.
 */
export function settingsWith(values: SettingValues = {}): Settings {
  const all = { ...DEFAULTS, ...values };
  // every key has a value: the defaults cover the keys the values leave out
  const group = <T extends object>(prefix: string, table: T) => groupOf(all, prefix, table);
  return Object.freeze({
    ...renderLimitsOf(all, values),
    concurrency: group("limits.concurrency", CONCURRENCY_DEFAULTS),
    server: group("server", SERVER_DEFAULTS),
    jobs: group("jobs", JOB_DEFAULTS),
    log: group("log", LOG_DEFAULTS),
    docs: group("docs", DOCS_DEFAULTS),
    branding: brandingOf(all),
    locale: localeOf(values),
    webhooks: group("webhooks", WEBHOOK_DEFAULTS),
    // the folder's templates are read by loadSettings, which checks the folder
    templates: Object.freeze({
      dir: all["templates.dir"] as string,
      catalogue: undefined,
      broken: [],
    }),
    reports: Object.freeze({ dir: all["reports.dir"] as string, stored: undefined, broken: [] }),
    render: group("render", RENDER_DEFAULTS),
    browser: group("browser", BROWSER_DEFAULTS),
    auth: Object.freeze({
      tokens: (values["auth.tokens"] as readonly TokenEntry[] | undefined) ?? null,
      issuers: (values["auth.issuers"] as readonly IssuerEntry[] | undefined) ?? null,
      allowInsecureIssuers: all["auth.allowInsecureIssuers"] as boolean,
    }),
  });
}

/**
 * The options of validateRequest that the settings fill: whether a problem names names, and the
 * operator's reports. Throws a TypeError for settings whose reports.dir loadSettings has not read.
 */
export function validateOptionsOf({ render, reports }: Settings): ValidateOptions {
  const { dir, stored, broken } = reports;
  if (dir !== "" && stored === undefined) throw new TypeError("reports.dir is not read yet.");
  const { namesInProblems } = render;
  return stored === undefined ? { namesInProblems } : { namesInProblems, reports: stored, broken };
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

/**
 * The options of renderPdf that the settings fill, the branding among them, for a request that
 * names the report `report` of the server, or none. Throws a TypeError
 * for settings whose templates.dir loadSettings has not read: a render would quietly offer only
 * the built-in templates.
 */
export function renderOptionsOf(
  settings: Settings,
  report?: string,
): Pick<
  RenderOptions,
  | "catalogue"
  | "brokenTemplates"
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
  | "operatorNames"
  | "locale"
  | "branding"
> {
  const { dir, catalogue, broken } = settings.templates;
  if (dir !== "" && catalogue === undefined) throw new TypeError("templates.dir is not read yet.");
  const stored = storedReport(settings.reports.stored, report);
  return {
    ...(catalogue === undefined ? {} : { catalogue, brokenTemplates: broken }),
    ...(stored === undefined ? {} : { operatorNames: stored.names }),
    timeoutMs: settings.jobTimeoutMs,
    failOn: settings.render.failOn,
    namesInProblems: settings.render.namesInProblems,
    locale: settings.locale,
    branding: settings.branding,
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
