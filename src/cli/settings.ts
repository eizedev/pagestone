// The operator's settings as the command line reads them: the configuration file of --config or
// PAGESTONE_CONFIG, then the PAGESTONE_ variables, the same sources and order as the server's
// (src/engine/settings/). A wrong setting is wrong usage, as for the server, with every problem.
import { readSettings, resolveSettings, type Settings } from "../engine/index.ts";
import { CliError, EXIT_CODES } from "./problems.ts";

/** The settings to render with, or a CliError `settings-invalid` that lists every wrong one. */
export async function settingsOf(
  file: string | undefined,
  env: NodeJS.ProcessEnv,
): Promise<Settings> {
  const resolved = resolveSettings(await readSettings(env, file));
  if ("settings" in resolved) return resolved.settings;
  const { problems } = resolved;
  const count = problems.length === 1 ? "1 setting is" : `${String(problems.length)} settings are`;
  throw new CliError(EXIT_CODES.usage, {
    code: "settings-invalid",
    message: `${count} wrong.`,
    settings: problems,
    hint: "Correct each one, or leave it unset for its default.",
  });
}
