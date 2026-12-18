// How the server starts with its settings: every problem of every source on standard error and
// exit code 2, or the settings it serves with. The settings themselves, their check and their
// sources are the engine's (src/engine/settings/), shared with the command line.
import {
  resolveSettings,
  type Settings,
  type SettingsLayer,
  type SettingsProblem,
} from "../engine/index.ts";

/** The exit code of a server that does not start for its settings: a usage error, as on the CLI. */
export const SETTINGS_EXIT_CODE = 2;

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
): Settings | typeof SETTINGS_EXIT_CODE {
  const resolved = resolveSettings(layers);
  if ("settings" in resolved) return resolved.settings;
  stderr.write(problemsText(resolved.problems));
  return SETTINGS_EXIT_CODE;
}
