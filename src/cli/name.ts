// The name the command line calls itself in its help and messages. An operator can set another one
// (decision 0002); the command stays `pagestone`. The name never comes from argv[1]: a shell
// alias, a wrapper script and the npm shim on Windows give the real script's path there.
import { UNPRINTABLE } from "./text.ts";

/** The name without a setting. */
const DEFAULT_NAME = "pagestone";

/** A name is one short line: longer ones are cut, in characters. */
const NAME_LENGTH = 64;

/**
 * The display name: `PAGESTONE_CLI_NAME` without its control characters and cut to one short
 * line, or `pagestone` when it is not set or nothing printable is left. `branding.name` from the
 * configuration (#25) takes its place first once the configuration exists.
 */
export function displayName(env: NodeJS.ProcessEnv): string {
  const given = (env.PAGESTONE_CLI_NAME ?? "").replace(UNPRINTABLE, "").trim();
  const name = Array.from(given).slice(0, NAME_LENGTH).join("").trim();
  return name === "" ? DEFAULT_NAME : name;
}
