// The folder each uploaded report is kept in, by its name (../name.ts). Only lower-case letters,
// digits, `-`, `_` and dots are in a name, so it never leaves the store's folder, and two names never
// share a folder where a file system takes upper and lower case for the same.
import { isReportName } from "../name.ts";

/**
 * The folder of the report `name`. `~` is in no name, so the area's end stays readable, and the
 * marks at both ends keep names such as `con` or `a.` usable on Windows.
 */
export function folderOf(name: string): string {
  if (!isReportName(name)) throw new RangeError("not the name of a report");
  return `r~${name.replace("/", "~")}~`;
}

/** The report a folder is for, or undefined for any other entry. */
export function nameOfFolder(folder: string): string | undefined {
  if (!folder.startsWith("r~") || !folder.endsWith("~")) return undefined;
  const name = folder.slice(2, -1).replace("~", "/");
  return isReportName(name) ? name : undefined;
}
