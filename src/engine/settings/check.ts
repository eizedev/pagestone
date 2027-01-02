// The check of what an operator set, before the server starts or the command line renders. Each
// source (the configuration file, the environment) is checked on its own against SETTINGS, and
// every problem of every source is collected, so one start lists all of them. A relative path
// counts from the folder of the configuration file that holds it, and from the working folder in
// a variable (resolvedPaths). resolveSettings then lays the sources over the defaults in the order
// given: a later source wins. Nothing reaches renderPdf that it would refuse later with a
// RangeError, which a caller could only be told as an internal error.
import path, { delimiter } from "node:path";
import { checkIssuers } from "../auth/issuers.ts";
import { checkTokens } from "../auth/tokens.ts";
import { isPlainObject } from "../util/plain-object.ts";
import { printableName, UNPRINTABLE } from "../util/printable.ts";
import {
  SETTINGS,
  settingsWith,
  type IntegerSetting,
  type Setting,
  type Settings,
  type SettingValue,
} from "./settings.ts";
import { MEASURED_IN } from "./ceilings.ts";
import { FILE_ONLY_PREFIXES, UNBOUNDED, VARIABLE_PREFIXES } from "./define.ts";
import { nearest } from "./nearest.ts";
import { REMOVED_GROUPS, removedSetting } from "./removed.ts";
import { unreadVariable, type UnreadVariable } from "./unread.ts";
import { pathSetting, type LineSetting, type NamesSetting } from "./kinds.ts";
import { isHost, isPath } from "./values.ts";
import { isPublicUrl } from "./webhooks.ts";

/** One wrong setting: where it was set, and what is wrong with it. */
export interface SettingsProblem {
  /** The variable's name, or the file and the key in it. */
  readonly source: string;
  readonly message: string;
}

/** The checked values of one source, by key, and the problems it has. */
export interface SettingsLayer {
  readonly values: Readonly<Record<string, SettingValue>>;
  readonly problems: readonly SettingsProblem[];
  /** The environment's `PAGESTONE_` variables nothing reads, for a warning: none from a file. */
  readonly unread?: readonly UnreadVariable[];
}

/** The longest piece of a wrong value a problem quotes. */
const QUOTED = 40;

const BY_KEY = new Map(SETTINGS.map((setting) => [setting.key, setting]));
const BY_VARIABLE = new Map(
  SETTINGS.flatMap((setting) => (setting.variable === null ? [] : [[setting.variable, setting]])),
);

/** A wrong value as a problem quotes it: short, without characters a terminal would act on. */
function shown(value: unknown): string {
  if (Array.isArray(value)) return "a list";
  if (typeof value === "object" && value !== null) return "an object";
  if (typeof value !== "string") return String(value);
  const clean = value.replace(UNPRINTABLE, "");
  return JSON.stringify(clean.length > QUOTED ? `${clean.slice(0, QUOTED)}...` : clean);
}

/**
 * The problem of a value where a group of settings belongs. It quotes no text: one in the place of a
 * group such as `auth` may be a token.
 */
const noGroup = (value: unknown): string =>
  `${typeof value === "string" ? "a text" : shown(value)} is not an object of settings.`;

/** What a whole-number setting allows, in words. */
function range({ min, max }: IntegerSetting): string {
  return max === UNBOUNDED
    ? `a whole number of at least ${String(min)}`
    : `a whole number from ${String(min)} to ${String(max)}`;
}

/** The problem of a value outside its setting's range, or undefined when it fits. */
function outOfRange(setting: IntegerSetting, value: number, given: unknown): string | undefined {
  if (Number.isSafeInteger(value) && value >= setting.min && value <= setting.max) return undefined;
  if (Number.isInteger(value) && value > setting.max) {
    // an unbounded setting stops only where a number can no longer be held exactly
    if (setting.max === UNBOUNDED) return `${shown(given)} is too large to be held exactly.`;
    const over = `${shown(given)} is more than ${String(setting.max)}`;
    return setting.measured
      ? `${over}, the ceiling of ${setting.key}, ${MEASURED_IN}: ${String(setting.maxReason)}. A higher ceiling needs a new measurement; "Ceilings" in the configuration reference says how.`
      : `${over}, the most it can be: ${String(setting.maxReason)}.`;
  }
  return `${shown(given)} is not ${range(setting)}.`;
}

/**
 * The list of the sign-in that `given` holds, or the problem with it. Only in a file, so never
 * text; a problem names an entry by its place, never a token's hash.
 */
function checkedList(
  kind: "tokens" | "issuers",
  given: unknown,
): { value: SettingValue } | { wrong: string } {
  const result = kind === "tokens" ? checkTokens(given) : checkIssuers(given);
  if ("problem" in result) return { wrong: result.problem };
  return { value: "tokens" in result ? result.tokens : result.issuers };
}

/** The settings that are one line of text, and what each kind allows, as its problem says. */
type TextSetting = Extract<Setting, { kind: "host" | "folder" | "choice" }>;

const TEXT_KINDS: Readonly<
  Record<
    TextSetting["kind"],
    { ok: (value: string, setting: TextSetting) => boolean; is: (setting: TextSetting) => string }
  >
> = {
  host: { ok: isHost, is: () => "an IP address or a host name" },
  folder: { ok: isPath, is: () => "the path of a folder" },
  choice: {
    ok: (value, setting) => (setting as ChoiceOf).values.includes(value),
    is: (setting) => `one of ${(setting as ChoiceOf).values.join(", ")}`,
  },
};

type ChoiceOf = Extract<Setting, { kind: "choice" }>;

/** The value of a setting of one line of text, or the problem with it. */
function checkedText(setting: TextSetting, given: unknown): { value: string } | { wrong: string } {
  const kind = TEXT_KINDS[setting.kind];
  return typeof given === "string" && kind.ok(given, setting)
    ? { value: given }
    : { wrong: `${shown(given)} is not ${kind.is(setting)}.` };
}

/**
 * The value of `setting` that `given` holds, or the problem with it. `given` is a JSON value from
 * a file, or the trimmed text of a variable when `fromText` is true.
 */
function checked(
  setting: Setting,
  given: unknown,
  fromText: boolean,
): { value: SettingValue } | { wrong: string } {
  switch (setting.kind) {
    case "integer":
      return checkedInteger(setting, given, fromText);
    case "boolean": {
      const value = fromText ? { true: true, false: false }[given as string] : given;
      return typeof value === "boolean"
        ? { value }
        : { wrong: `${shown(given)} is not true or false.` };
    }
    case "host":
    case "folder":
    case "choice":
      return checkedText(setting, given);
    case "tokens":
    case "issuers":
      return checkedList(setting.kind, given);
    case "names":
      return checkedNames(setting, given, fromText);
    case "url":
      return checkedUrl(given);
    case "line":
      return checkedLine(setting, given, fromText);
  }
}

/**
 * The value of a setting of one line under its own rule, or the problem, which quotes nothing of
 * the value: an address may hold a user. `none`, and in a file also null, switch off a setting
 * that can be.
 */
function checkedLine(
  setting: LineSetting,
  given: unknown,
  fromText: boolean,
): { value: SettingValue } | { wrong: string } {
  if (setting.off && (given === "none" || (!fromText && given === null))) return { value: null };
  if (typeof given === "string") return setting.check(given);
  return { wrong: `The value is not text${setting.off ? " or null" : ""}.` };
}

/** The value of a whole-number setting, or the problem. */
function checkedInteger(
  setting: IntegerSetting,
  given: unknown,
  fromText: boolean,
): { value: SettingValue } | { wrong: string } {
  const value = fromText
    ? /^\d+$/.test(given as string)
      ? Number(given)
      : Number.NaN
    : typeof given === "number"
      ? given
      : Number.NaN;
  const wrong = outOfRange(setting, value, given);
  return wrong === undefined ? { value } : { wrong };
}

/**
 * The address of a url setting without its trailing slashes, or the problem. The problem quotes
 * nothing of the value, which may hold a password.
 */
function checkedUrl(given: unknown): { value: SettingValue } | { wrong: string } {
  return typeof given === "string" && (given === "" || isPublicUrl(given))
    ? { value: given.replace(/(?<!\/)\/+$/, "") }
    : { wrong: "The value is not an http or https address without a user, a query or a fragment." };
}

/** The entries of a names setting, from a JSON array or a variable's separated text, or the problem. */
function checkedNames(
  setting: NamesSetting,
  given: unknown,
  fromText: boolean,
): { value: SettingValue } | { wrong: string } {
  const entries = fromText
    ? (given as string)
        .split(setting.of === "path" ? delimiter : ",")
        .map((entry) => entry.trim())
        .filter((entry) => entry !== "")
    : given;
  if (!Array.isArray(entries)) return { wrong: `${shown(given)} is not a list.` };
  if (entries.length > setting.max) {
    return { wrong: `The list holds more than ${String(setting.max)} entries, the most it may.` };
  }
  const fits = setting.of === "path" ? isPath : isHost;
  const index = entries.findIndex((entry) => typeof entry !== "string" || !fits(entry));
  if (index === -1) {
    // a host name in lower case, as an address's host is compared
    const each = (entry: string) => (setting.of === "host" ? entry.toLowerCase() : entry);
    return { value: Object.freeze((entries as string[]).map(each)) };
  }
  const what = setting.of === "path" ? "a path" : "a host name";
  return { wrong: `Entry ${String(index + 1)}, ${shown(entries[index])}, is not ${what}.` };
}

/**
 * The checked `values` of one source with each path made absolute: a relative one counts from
 * `base`, the configuration file's folder or the working folder. So the same file works from any
 * folder the server or the command starts in, and nothing after the check depends on it. `paths`
 * is the platform's path module; a test gives path.win32 to check Windows paths on any system.
 * @internal exported for that test
 */
export function resolvedPaths(
  values: Record<string, SettingValue>,
  base: string,
  paths: Pick<typeof path, "resolve"> = path,
): Record<string, SettingValue> {
  const resolved = { ...values };
  for (const [key, value] of Object.entries(values)) {
    const setting = BY_KEY.get(key);
    if (setting === undefined || !pathSetting(setting)) continue;
    // a line switched off is null
    if (typeof value === "string") resolved[key] = paths.resolve(base, value);
    else if (Array.isArray(value)) {
      resolved[key] = Object.freeze((value as string[]).map((each) => paths.resolve(base, each)));
    }
  }
  return resolved;
}

/** " Did you mean ...?" with the nearest name, or "" when none is near enough to be a typo. */
function didYouMean(name: string, names: Iterable<string>): string {
  const best = nearest(name, names);
  return best === undefined ? "" : ` Did you mean ${best}?`;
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
 * The settings of a parsed configuration file, named `source` in problems. A relative path in it
 * counts from `base`, the file's folder, or the working folder without one (resolvedPaths). Its
 * keys nest as the setting's key does (`{ "limits": { "budget": { "pages": 200 } } }`), one name
 * per level, as its schema (schema.ts) describes it: a name with a dot is refused, so a file has
 * one shape. A `$schema` at the top is for editors and is left alone. Each value must be a JSON
 * number in its setting's range, a host or a word a string, a yes or no a JSON boolean, a line of
 * text a string or, where `none` switches it off, null. Reading and parsing the file is load.ts's.
 */
export function settingsFromObject(
  object: unknown,
  source: string,
  base: string = process.cwd(),
): SettingsLayer {
  const values: Record<string, SettingValue> = {};
  const problems: SettingsProblem[] = [];
  const walk = (node: Record<string, unknown>, prefix: string) => {
    for (const [name, value] of Object.entries(node)) {
      if (prefix === "" && name === "$schema") continue;
      const key = prefix === "" ? name : `${prefix}.${name}`;
      const at = `${source}, ${printableName(key)}`;
      const setting = BY_KEY.get(key);
      const removed = removedSetting(key, value);
      if (name.includes(".")) {
        problems.push({ source: at, message: "A name holds a dot; nest each part as an object." });
      } else if (removed !== undefined) {
        problems.push({ source: at, message: removed });
      } else if (GROUPS.has(key) || REMOVED_GROUPS.has(key)) {
        if (isPlainObject(value)) walk(value, key);
        else problems.push({ source: at, message: noGroup(value) });
      } else if (setting === undefined) {
        const message = `There is no such setting.${didYouMean(name, namesIn(prefix))}`;
        problems.push({ source: at, message });
      } else {
        const result = checked(setting, value, false);
        if ("value" in result) values[key] = result.value;
        else problems.push({ source: at, message: result.wrong });
      }
    }
  };
  if (isPlainObject(object)) walk(object, "");
  else problems.push({ source, message: noGroup(object) });
  return { values: resolvedPaths(values, base), problems };
}

/**
 * The settings in the PAGESTONE_ variables of `env`. An empty variable counts as not set. A
 * variable under the prefix of a group of settings (VARIABLE_PREFIXES) that names no setting is a
 * problem, so a typo does not leave a setting at its default unnoticed, and so is a variable of a
 * group set only in the file (FILE_ONLY_PREFIXES), such as the API tokens. Any other `PAGESTONE_`
 * variable that nothing reads is `unread`: a warning, since it changes nothing. A yes or no is written
 * `true` or `false`, and `none` switches off a line of text that can be. A relative path counts
 * from the working folder (resolvedPaths).
 */
export function settingsFromEnvironment(env: NodeJS.ProcessEnv): SettingsLayer {
  const prefixes = Object.values(VARIABLE_PREFIXES);
  const values: Record<string, SettingValue> = {};
  const problems: SettingsProblem[] = [];
  const unread: UnreadVariable[] = [];
  for (const [variable, raw] of Object.entries(env)) {
    const text = raw?.trim() ?? "";
    if (text === "") continue;
    if (FILE_ONLY_PREFIXES.some((prefix) => variable.startsWith(prefix))) {
      const message = "This is set only in the configuration file, never in a variable.";
      problems.push({ source: printableName(variable), message });
      continue;
    }
    const removed = removedSetting(variable, text);
    if (removed !== undefined) {
      problems.push({ source: variable, message: removed });
      continue;
    }
    if (!prefixes.some((prefix) => variable.startsWith(prefix))) {
      const outside = unreadVariable(variable, text, BY_VARIABLE.keys());
      if (outside !== undefined) unread.push(outside);
      continue;
    }
    const setting = BY_VARIABLE.get(variable);
    if (setting === undefined) {
      const message = `There is no such setting.${didYouMean(variable, BY_VARIABLE.keys())}`;
      problems.push({ source: printableName(variable), message });
      continue;
    }
    const result = checked(setting, text, true);
    if ("value" in result) values[setting.key] = result.value;
    else problems.push({ source: variable, message: result.wrong });
  }
  return { values: resolvedPaths(values, process.cwd()), problems, unread };
}

/** The settings from the layers over the defaults, a later layer winning, or every problem. */
export function resolveSettings(
  layers: readonly SettingsLayer[],
): { settings: Settings } | { problems: readonly SettingsProblem[] } {
  const problems = layers.flatMap((layer) => layer.problems);
  if (problems.length > 0) return { problems };
  return { settings: settingsSkippingProblems(layers) };
}

/**
 * The settings from the values of the layers that passed their check, a later layer winning,
 * whatever problems the layers have: a wrong value keeps its default. Only for what is shown
 * before a command reads its settings, such as the command line's name in its help; whatever
 * renders or serves takes resolveSettings, which refuses every problem.
 */
export function settingsSkippingProblems(layers: readonly SettingsLayer[]): Settings {
  return settingsWith(
    layers.reduce<Record<string, SettingValue>>((all, layer) => ({ ...all, ...layer.values }), {}),
  );
}

/** How many settings are wrong, as the first line of a report says it: "2 settings are wrong." */
export function wrongCount(problems: readonly SettingsProblem[]): string {
  const count = problems.length === 1 ? "1 setting is" : `${String(problems.length)} settings are`;
  return `${count} wrong.`;
}
