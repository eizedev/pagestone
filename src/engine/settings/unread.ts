// The PAGESTONE_ variables outside every group of settings that nothing reads, such as a typo
// that leaves a setting at its default: the server warns of them (settingsFromEnvironment's
// `unread`). The ones something else reads (OTHER_VARIABLES) and the ones Kubernetes sets for a
// Service are none of them.
import { printableName, NAMED } from "../util/printable.ts";
import { OTHER_VARIABLES, READ_VARIABLES, VARIABLE_PREFIX } from "./define.ts";
import { nearest } from "./nearest.ts";

/** A `PAGESTONE_` variable nothing reads, as a warning shows it, and the known one nearest to it. */
export interface UnreadVariable {
  readonly variable: string;
  readonly nearest?: string;
}

/**
 * The variables Kubernetes sets in every pod for a Service named like `pagestone`: its
 * `_SERVICE_HOST`, `_SERVICE_PORT` and `_PORT_<port>_<protocol>` ones, and `_PORT` with an address
 * such as `tcp://10.0.0.1:8080` as its value. The platform sets them, not the operator. The
 * expression looks back from the end of the name, so it reads the name once.
 */
const SERVICE_LINK =
  /(?<=_SERVICE_HOST|_SERVICE_PORT(?:_\w+)?|_PORT_\d+_(?:TCP|UDP|SCTP)(?:_\w+)?)$/;
const SERVICE_ADDRESS = /^(?:tcp|udp|sctp):\/\//;

/**
 * The variable probably meant by `variable`, which nothing reads: the one variable that adds a
 * group to it (`PAGESTONE_PORT` for `PAGESTONE_SERVER_PORT`), else the longest it adds to
 * (`PAGESTONE_CONFIG_FILE` for `PAGESTONE_CONFIG`), else the nearest within three edits, of the
 * variables `known`. Case does not count, so `pagestone_server_port` means `PAGESTONE_SERVER_PORT`.
 */
function meant(variable: string, known: readonly string[]): string | undefined {
  const upper = variable.toUpperCase();
  if (known.includes(upper)) return upper;
  const rest = upper.slice(VARIABLE_PREFIX.length);
  const grouped = known.filter((name) => name.endsWith(`_${rest}`));
  if (grouped.length === 1) return grouped[0];
  const shorter = known.filter((name) => upper.startsWith(`${name}_`));
  const longest = shorter.sort((a, b) => b.length - a.length)[0];
  return longest ?? nearest(upper, known);
}

/**
 * `variable` as an UnreadVariable, if it is a `PAGESTONE_` variable, in any case, outside every
 * group that nothing reads, such as `PAGESTONE_PORT` for `PAGESTONE_SERVER_PORT`, and no service link;
 * `settings` are the settings' variables.
 */
export function unreadVariable(
  variable: string,
  value: string,
  settings: Iterable<string>,
): UnreadVariable | undefined {
  const named = variable.toUpperCase().startsWith(VARIABLE_PREFIX);
  if (!named || OTHER_VARIABLES.includes(variable)) return undefined;
  if (SERVICE_LINK.test(variable) || SERVICE_ADDRESS.test(value)) return undefined;
  const near =
    variable.length > NAMED ? undefined : meant(variable, [...settings, ...READ_VARIABLES]);
  return { variable: printableName(variable), ...(near === undefined ? {} : { nearest: near }) };
}
