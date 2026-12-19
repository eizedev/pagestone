// How the server starts with its settings: every problem of every source on standard error, as
// text or as JSON lines in the log's format, and exit code 2, or the settings it serves with. The
// settings themselves, their check and their sources are the engine's (src/engine/settings/),
// shared with the command line.
import {
  loadSettings,
  settingsFromEnvironment,
  wrongCount,
  type Settings,
  type SettingsLayer,
  type SettingsProblem,
} from "../engine/index.ts";
import { createLog, formatOn, type LogStream } from "./log.ts";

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
 * The settings to start with, the templates of templates.dir read, or SETTINGS_EXIT_CODE after
 * writing every problem to `stderr`: the one call a server's start makes before it listens.
 */
export async function settingsOrExit(
  layers: readonly SettingsLayer[],
  env: NodeJS.ProcessEnv,
  stderr: LogStream,
): Promise<Settings | typeof SETTINGS_EXIT_CODE> {
  const resolved = await loadSettings(layers);
  if ("settings" in resolved) return resolved.settings;
  writeProblems(resolved.problems, env, stderr);
  return SETTINGS_EXIT_CODE;
}
