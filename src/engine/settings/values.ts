// What a host and a path are as the values of a setting: the checks check.ts applies to
// server.host and to the paths, such as jobs.dir.
import { isIP } from "node:net";

/** The longest host name DNS allows. */
const HOST_LENGTH = 253;

/** Whether `value` names a host: an IP address, or a host name of letters, digits, hyphens and dots. */
export function isHost(value: string): boolean {
  if (isIP(value) !== 0) return true;
  return (
    value.length <= HOST_LENGTH &&
    /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*$/i.test(value)
  );
}

/** The longest path most file systems take (PATH_MAX on Linux). */
const PATH_LENGTH = 4096;

/**
 * Whether `value` is a path, absolute or relative, without a control character. check.ts resolves
 * a relative one (resolvedPath).
 */
export function isPath(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= PATH_LENGTH &&
    // eslint-disable-next-line no-control-regex -- a control character is what is refused
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}
