// The operator's settings as the command line reads them: the configuration file of --config or
// PAGESTONE_CONFIG, then the PAGESTONE_ variables, the same sources and order as the server's
// (src/engine/settings/). A wrong setting is wrong usage, as for the server, with every problem.
import {
  loadSettings,
  readSettings,
  wrongCount,
  type Settings,
  type SettingsLayer,
} from "../engine/index.ts";
import { CliError, EXIT_CODES } from "./problems.ts";

/**
 * The settings to render with, the templates of templates.dir read, or a CliError
 * `settings-invalid` that lists every wrong one.
 */
export async function settingsOf(
  file: string | undefined,
  env: NodeJS.ProcessEnv,
): Promise<Settings> {
  return settingsFrom(await readSettings(env, file));
}

/** The settings of the sources `layers`, or the CliError `settings-invalid`, as settingsOf says. */
export async function settingsFrom(layers: readonly SettingsLayer[]): Promise<Settings> {
  const resolved = await loadSettings(layers);
  if ("settings" in resolved) return resolved.settings;
  const { problems } = resolved;
  throw new CliError(EXIT_CODES.usage, {
    code: "settings-invalid",
    message: wrongCount(problems),
    settings: problems,
    hint: "Correct each one, or leave it unset for its default.",
  });
}
