// The name the command line calls itself in its help and messages. An operator can set another one
// (decision 0002); the command stays `pagestone`. The name never comes from argv[1]: a shell
// alias, a wrapper script and the npm shim on Windows give the real script's path there.
import { UNPRINTABLE } from "../engine/index.ts";

/** The name without a setting: the command itself. */
const DEFAULT_NAME = "pagestone";

/** A name is one short line: longer ones are cut, in characters. */
const NAME_LENGTH = 64;

/**
 * The display name: `PAGESTONE_CLI_NAME` without its control characters and cut to one short
 * line, else the branding setting `name` when the operator set one (`brandingName`, checked by
 * resolveBranding), else `pagestone`. The variable of the command line wins over the name of every
 * interface, so an operator can give the command line a name of its own.
 */
export function displayName(env: NodeJS.ProcessEnv, brandingName?: string): string {
  const given = (env.PAGESTONE_CLI_NAME ?? "").replace(UNPRINTABLE, "").trim();
  const name = Array.from(given).slice(0, NAME_LENGTH).join("").trim();
  return name === "" ? (brandingName ?? DEFAULT_NAME) : name;
}
