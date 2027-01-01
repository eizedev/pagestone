// How a setting is defined: the environment variable made from its key, the bounds of a number,
// and one maker per kind of setting. The table of every setting is settings.ts.
import { MAX_TIMEOUT_MS } from "../job.ts";
import type { Bound, ChoiceSetting, IntegerSetting, NamesSetting, Setting } from "./kinds.ts";
import { WEBHOOK_DOCS } from "./webhooks.ts";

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
  branding: "PAGESTONE_BRANDING_",
  webhooks: "PAGESTONE_WEBHOOKS_",
  render: "PAGESTONE_RENDER_",
  locale: "PAGESTONE_LOCALE_",
  browser: "PAGESTONE_BROWSER_",
  design: "PAGESTONE_DESIGN_",
  fonts: "PAGESTONE_FONTS_",
  templates: "PAGESTONE_TEMPLATES_",
  reports: "PAGESTONE_REPORTS_",
  folders: "PAGESTONE_FOLDERS_",
  storage: "PAGESTONE_STORAGE_",
});

/**
 * The start of a variable of a group set only in the file: such a variable is a problem that
 * says so, rather than a setting that is quietly not read.
 */
export const FILE_ONLY_PREFIXES: readonly string[] = Object.freeze(["PAGESTONE_AUTH_"]);

/** The start of every variable Pagestone reads. */
export const VARIABLE_PREFIX = "PAGESTONE_";

/** The variable that names the configuration file when no file is given. */
export const CONFIG_VARIABLE = "PAGESTONE_CONFIG";

/** The variable that gives the command line another name (src/cli/name.ts). */
export const CLI_NAME_VARIABLE = "PAGESTONE_CLI_NAME";

/**
 * The `PAGESTONE_` variables outside every group that Pagestone reads: the configuration file's
 * (load.ts) and the command line's name (src/cli/name.ts). A warning of a variable nothing reads
 * may name one of them as the one probably meant.
 */
export const READ_VARIABLES: readonly string[] = Object.freeze([
  CONFIG_VARIABLE,
  CLI_NAME_VARIABLE,
]);

/**
 * The `PAGESTONE_` variables outside every group the server does not warn of: READ_VARIABLES
 * and the folders the Compose files in docker/ take from the operator's shell. The server warns of
 * any other variable outside a group it is started with (settingsFromEnvironment's `unread`).
 */
export const OTHER_VARIABLES: readonly string[] = Object.freeze([
  ...READ_VARIABLES,
  "PAGESTONE_REPORTS",
  "PAGESTONE_CONFIG_DIR",
]);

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

/** A whole-number setting `key`, at least `min`, explained at `docs`, up to `bound` if given. */
export const setting = (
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
    measured: bound?.measured ?? false,
    docs,
  });

/** The longest timer Node.js keeps (job.ts): checkTimeout refuses a longer one. */
export const TIMEOUT_BOUND: Bound = {
  max: MAX_TIMEOUT_MS,
  reason: "the longest timer Node.js keeps",
  measured: false,
};

/** The highest TCP port. */
export const PORT_BOUND: Bound = { max: 65_535, reason: "the highest TCP port", measured: false };

/** A setting `key` that is one of `values`, explained at `docs`. */
export const choice = (
  key: string,
  values: readonly string[],
  value: string,
  docs: string,
): ChoiceSetting =>
  Object.freeze({ kind: "choice", key, variable: variableOf(key), default: value, values, docs });

/** A yes-or-no setting `key`, explained at `docs`; `variable` null sets it only in the file. */
export const flag = (
  key: string,
  value: boolean,
  docs: string,
  variable: string | null = variableOf(key),
): Setting => Object.freeze({ kind: "boolean", key, variable, default: value, docs });

/** The list `auth.<kind>` of the sign-in, set only in the file. */
export const list = (kind: "tokens" | "issuers", docs: string): Setting =>
  Object.freeze({ kind, key: `auth.${kind}`, variable: null, default: null, docs });

/** A setting `key` that is a list of `of`, at most `max` of them, empty by default. */
export const names = (
  key: string,
  of: NamesSetting["of"],
  max: number,
  docs = WEBHOOK_DOCS,
): NamesSetting =>
  Object.freeze({
    kind: "names",
    key,
    variable: variableOf(key),
    default: Object.freeze([]),
    of,
    max,
    docs,
  });

/** The names of a table of defaults, typed as its keys. */
export const keysOf = <T extends object>(table: T) => Object.keys(table) as (keyof T & string)[];

/**
 * The values of the settings `<prefix>.<name>` for each name of `table`, out of `all`, which holds
 * a value for every key: the checked values over the defaults.
 */
export const groupOf = <T extends object>(
  all: Readonly<Record<string, unknown>>,
  prefix: string,
  table: T,
) =>
  Object.freeze(
    Object.fromEntries(keysOf(table).map((name) => [name, all[`${prefix}.${name}`]])),
  ) as { readonly [K in keyof T]: T[K] };
