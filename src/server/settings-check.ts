// The check of what an operator set, before the server starts. Each source (the configuration
// file, the environment) is checked on its own against SETTINGS, and every problem of every source
// is collected, so one start lists all of them. resolveSettings then lays the sources over the
// defaults in the order given: a later source wins. Nothing reaches renderPdf that it would refuse
// later with a RangeError, which a caller could only be told as an internal error.
import { isPlainObject, UNPRINTABLE } from "../engine/index.ts";
import {
  SETTINGS,
  serverSettingsOf,
  UNBOUNDED,
  VARIABLE_PREFIX,
  type ServerSettings,
  type Setting,
} from "./settings.ts";

/** One wrong setting: where it was set, and what is wrong with it. */
export interface SettingsProblem {
  /** The variable's name, or the file and the key in it. */
  readonly source: string;
  readonly message: string;
}

/** The checked values of one source, by key, and the problems it has. */
export interface SettingsLayer {
  readonly values: Readonly<Record<string, number>>;
  readonly problems: readonly SettingsProblem[];
}

/** The exit code of a server that does not start for its settings: a usage error, as on the CLI. */
export const SETTINGS_EXIT_CODE = 2;

/** The longest piece of a wrong value a problem quotes. */
const QUOTED = 40;

const BY_KEY = new Map(SETTINGS.map((setting) => [setting.key, setting]));
const BY_VARIABLE = new Map(SETTINGS.map((setting) => [setting.variable, setting]));

/** A wrong value as a problem quotes it: short, without characters a terminal would act on. */
function shown(value: unknown): string {
  if (Array.isArray(value)) return "a list";
  if (typeof value === "object" && value !== null) return "an object";
  if (typeof value !== "string") return String(value);
  const clean = value.replace(UNPRINTABLE, "");
  return JSON.stringify(clean.length > QUOTED ? `${clean.slice(0, QUOTED)}...` : clean);
}

/** The longest name a problem shows, and looks for a near setting to. */
const NAMED = 80;

/** A name from a file or the environment as a problem shows it: short and printable. */
function named(name: string): string {
  const clean = name.replace(UNPRINTABLE, "");
  return clean.length > NAMED ? `${clean.slice(0, NAMED)}...` : clean;
}

/** What a setting allows, in words. */
function range({ min, max }: Setting): string {
  return max === UNBOUNDED
    ? `a whole number of at least ${String(min)}`
    : `a whole number from ${String(min)} to ${String(max)}`;
}

/** The problem of a value outside its setting's range, or undefined when it fits. */
function outOfRange(setting: Setting, value: number, given: unknown): string | undefined {
  if (Number.isSafeInteger(value) && value >= setting.min && value <= setting.max) return undefined;
  if (Number.isInteger(value) && value > setting.max) {
    return `${shown(given)} is more than ${String(setting.max)}, the most it can be.`;
  }
  return `${shown(given)} is not ${range(setting)}.`;
}

/** The number of edits that turn `a` into `b`. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      next[j] = Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + cost);
    }
    row = next;
  }
  return row[b.length] ?? 0;
}

/** " Did you mean ...?" with the nearest name, or "" when none is near enough to be a typo. */
function didYouMean(name: string, names: Iterable<string>): string {
  if (name.length > NAMED) return "";
  let best = "";
  // up to three edits: a slip of a letter or two, not another word
  let bestDistance = 4;
  for (const candidate of names) {
    const edits = distance(name.toLowerCase(), candidate.toLowerCase());
    if (edits < bestDistance) [best, bestDistance] = [candidate, edits];
  }
  return best === "" ? "" : ` Did you mean ${best}?`;
}

/** The groups of keys, such as `limits` and `limits.budget`: what an object in a file may be. */
const GROUPS = new Set(
  SETTINGS.flatMap(({ key }) =>
    key
      .split(".")
      .slice(0, -1)
      .map((_, index, parts) => parts.slice(0, index + 1).join(".")),
  ),
);

/** The names a file may use directly inside the group `prefix` ("" for the top): what to suggest. */
function namesIn(prefix: string): string[] {
  const start = prefix === "" ? "" : `${prefix}.`;
  return [...BY_KEY.keys(), ...GROUPS]
    .filter((key) => key.startsWith(start) && !key.slice(start.length).includes("."))
    .map((key) => key.slice(start.length));
}

/**
 * The settings of a parsed configuration file, named `source` in problems. Its keys nest as the
 * setting's key does (`{ "limits": { "budget": { "pages": 200 } } }`), one name per level. This
 * shape is provisional until #30 settles the file's format; a name with a dot is refused so that no
 * second shape becomes interface meanwhile. Each value must be a JSON number in its setting's
 * range. Reading and parsing the file is the caller's.
 */
export function settingsFromObject(object: unknown, source: string): SettingsLayer {
  const values: Record<string, number> = {};
  const problems: SettingsProblem[] = [];
  const walk = (node: Record<string, unknown>, prefix: string) => {
    for (const [name, value] of Object.entries(node)) {
      const key = prefix === "" ? name : `${prefix}.${name}`;
      const at = `${source}, ${named(key)}`;
      const setting = BY_KEY.get(key);
      if (name.includes(".")) {
        problems.push({ source: at, message: "A name holds a dot; nest each part as an object." });
      } else if (GROUPS.has(key)) {
        if (isPlainObject(value)) walk(value, key);
        else
          problems.push({ source: at, message: `${shown(value)} is not an object of settings.` });
      } else if (setting === undefined) {
        const message = `There is no such setting.${didYouMean(name, namesIn(prefix))}`;
        problems.push({ source: at, message });
      } else {
        const wrong =
          typeof value === "number"
            ? outOfRange(setting, value, value)
            : `${shown(value)} is not ${range(setting)}.`;
        if (wrong === undefined) values[key] = value as number;
        else problems.push({ source: at, message: wrong });
      }
    }
  };
  if (isPlainObject(object)) walk(object, "");
  else problems.push({ source, message: `${shown(object)} is not an object of settings.` });
  return { values, problems };
}

/**
 * The settings in the PAGESTONE_ variables of `env`. An empty variable counts as not set, as the
 * branding variables do. A variable under PAGESTONE_LIMITS_ that names no setting is a problem, so
 * a typo does not leave a limit at its default unnoticed.
 */
export function settingsFromEnvironment(env: NodeJS.ProcessEnv): SettingsLayer {
  const values: Record<string, number> = {};
  const problems: SettingsProblem[] = [];
  for (const [variable, raw] of Object.entries(env)) {
    if (!variable.startsWith(VARIABLE_PREFIX)) continue;
    const text = raw?.trim() ?? "";
    if (text === "") continue;
    const setting = BY_VARIABLE.get(variable);
    if (setting === undefined) {
      const message = `There is no such setting.${didYouMean(variable, BY_VARIABLE.keys())}`;
      problems.push({ source: named(variable), message });
      continue;
    }
    const value = /^\d+$/.test(text) ? Number(text) : Number.NaN;
    const wrong = outOfRange(setting, value, text);
    if (wrong === undefined) values[setting.key] = value;
    else problems.push({ source: variable, message: wrong });
  }
  return { values, problems };
}

/** The settings from the layers over the defaults, a later layer winning, or every problem. */
export function resolveSettings(
  layers: readonly SettingsLayer[],
): { settings: ServerSettings } | { problems: readonly SettingsProblem[] } {
  const problems = layers.flatMap((layer) => layer.problems);
  if (problems.length > 0) return { problems };
  return {
    settings: serverSettingsOf(
      layers.reduce<Record<string, number>>((all, layer) => ({ ...all, ...layer.values }), {}),
    ),
  };
}

/** The text a server that does not start writes: a first line, then one line per problem. */
export function problemsText(problems: readonly SettingsProblem[]): string {
  const count = problems.length === 1 ? "1 setting is" : `${String(problems.length)} settings are`;
  const lines = problems.map(({ source, message }) => `${source}: ${message}`);
  return `The server does not start: ${count} wrong.\n${lines.join("\n")}\n`;
}

/**
 * The settings to start with, or SETTINGS_EXIT_CODE after writing every problem to `stderr`: the
 * one call a server's start makes before it listens.
 */
export function settingsOrExit(
  layers: readonly SettingsLayer[],
  stderr: { write(text: string): unknown },
): ServerSettings | typeof SETTINGS_EXIT_CODE {
  const resolved = resolveSettings(layers);
  if ("settings" in resolved) return resolved.settings;
  stderr.write(problemsText(resolved.problems));
  return SETTINGS_EXIT_CODE;
}
