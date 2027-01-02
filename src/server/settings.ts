// How the server starts with its settings: every problem of every source on standard error, as text
// or as JSON lines in the log's format, and exit code 2, or the settings it serves with, and a line
// for the PAGESTONE_ variables nothing reads and for each problem of a broken file of the
// operator's. The settings themselves, their check and their sources are the engine's
// (src/engine/settings/), shared with the command line.
import {
  fontNotes,
  loadSettings,
  operatorProblems,
  settingsFromEnvironment,
  wrongCount,
  type Settings,
  type SettingsLayer,
  type SettingsProblem,
} from "../engine/index.ts";
import { createLog, formatOn, type Log, type LogStream } from "./log.ts";

/** The exit code of a server that does not start for its settings: a usage error, as on the CLI. */
export const SETTINGS_EXIT_CODE = 2;

/**
 * The format the problems are written in, before there is a log: what PAGESTONE_LOG_FORMAT asks
 * for where it is right, else `auto`. The configuration file is not read for it: it may be the
 * file that is wrong.
 */
function startFormat(env: NodeJS.ProcessEnv, stderr: LogStream): "text" | "json" {
  const { values } = settingsFromEnvironment({ PAGESTONE_LOG_FORMAT: env.PAGESTONE_LOG_FORMAT });
  const format = values["log.format"];
  return formatOn(format === "text" || format === "json" ? format : "auto", stderr);
}

/**
 * Writes why a server does not start: as text, a first line, then one line per problem; as JSON,
 * as pivotkit does, an `error` line with the code `settings-invalid` and one for each problem,
 * so a JSON log stays JSON.
 */
function writeProblems(
  problems: readonly SettingsProblem[],
  env: NodeJS.ProcessEnv,
  stderr: LogStream,
): void {
  const first = `The server does not start: ${wrongCount(problems)}`;
  const lines = problems.map(({ source, message }) => `${source}: ${message}`);
  if (startFormat(env, stderr) === "text") {
    stderr.write(`${first}\n${lines.join("\n")}\n`);
    return;
  }
  const log = createLog({ level: "error", format: "json" }, stderr);
  for (const msg of [first, ...lines]) {
    log.write("error", "error", msg, { code: "settings-invalid" }, true);
  }
}

/**
 * The settings to start with, the operator's files read, or SETTINGS_EXIT_CODE after
 * writing every problem to `stderr`: the one call a server's start makes before it listens.
 */
export async function settingsOrExit(
  layers: readonly SettingsLayer[],
  env: NodeJS.ProcessEnv,
  stderr: LogStream,
): Promise<Settings | typeof SETTINGS_EXIT_CODE> {
  const resolved = await loadSettings(layers, { useLastGood: true });
  if ("settings" in resolved) return resolved.settings;
  writeProblems(resolved.problems, env, stderr);
  return SETTINGS_EXIT_CODE;
}

/**
 * Warns of the `PAGESTONE_` variables nothing reads, at every level but off: a typo such as
 * `PAGESTONE_PORT` or `PAGESTONE_CONFIG_FILE` leaves the server at its defaults, perhaps without
 * its configuration file and its sign-in. The line names the variables, never their values.
 */
export function warnUnread(log: Log, layers: readonly SettingsLayer[]): void {
  const unread = layers
    .flatMap((layer) => layer.unread ?? [])
    .sort((a, b) => a.variable.localeCompare(b.variable, "en"));
  if (unread.length === 0) return;
  const named = unread.map(({ variable, nearest }) =>
    nearest === undefined ? variable : `${variable} (did you mean ${nearest}?)`,
  );
  log.write(
    "warn",
    "unread_variables",
    `Nothing reads these variables, so they change nothing: ${named.join(", ")}.`,
    { variables: unread.map(({ variable }) => variable).join(",") },
    true,
  );
}

/** The event of each code of a problem of the operator's files. */
const BROKEN_EVENTS = {
  "template-broken": "template_broken",
  "report-broken": "report_broken",
  "template-unknown": "default_template_unknown",
  "design-broken": "design_broken",
  "branding-invalid": "logo_broken",
  "branding-unreadable": "logo_broken",
} as const;

/**
 * Names every problem of the operator's files, at every level but off: a broken one stops nothing
 * but what needs it, so the log is where the operator learns of it. Those that `before` had
 * too were named when they came up. What fontNotes says is no problem, only worth knowing.
 */
export function warnBroken(log: Log, settings: Settings, before?: Settings): void {
  const known = new Set(before && operatorProblems(before).map((each) => JSON.stringify(each)));
  for (const problem of operatorProblems(settings)) {
    if (known.has(JSON.stringify(problem))) continue;
    const { code, source, message } = problem;
    const event = code === undefined ? "font_broken" : BROKEN_EVENTS[code];
    log.write("error", event, `${source}: ${message}`, code === undefined ? {} : { code }, true);
  }
  const textOf = ({ source, message }: SettingsProblem) => `${source}: ${message}`;
  const notes = new Set(before && fontNotes(before).map(textOf));
  for (const note of fontNotes(settings).map(textOf)) {
    if (!notes.has(note)) log.write("info", "font_note", note);
  }
}
