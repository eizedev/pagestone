// The name the command line calls itself in its help and messages, and the command a hint tells
// the reader to type. An operator can set another name (decision 0002); the command stays
// `pagestone`. The name never comes from argv[1]: a shell alias, a wrapper script and the npm shim
// on Windows give the real script's path there.
import { BRANDING_LIMITS, UNPRINTABLE } from "../engine/index.ts";

/**
 * The command, on every installation. A hint that says what to type names it, not the display
 * name, which may be no command at all, such as "Acme Reports". It is also the display name
 * without a setting.
 */
export const COMMAND = "pagestone";

/**
 * The display name: `PAGESTONE_CLI_NAME` without its control characters and cut to the length
 * of a branding name, else the branding setting `name` when the operator set one (`brandingName`, checked by
 * resolveBranding), else `pagestone`. The variable of the command line wins over the name of every
 * interface, so an operator can give the command line a name of its own.
 */
export function displayName(env: NodeJS.ProcessEnv, brandingName?: string): string {
  const given = (env.PAGESTONE_CLI_NAME ?? "").replace(UNPRINTABLE, "").trim();
  const name = Array.from(given).slice(0, BRANDING_LIMITS.name).join("").trim();
  return name === "" ? (brandingName ?? COMMAND) : name;
}
