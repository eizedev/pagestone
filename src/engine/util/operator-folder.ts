// Reading a folder of the operator's that a setting names: templates.dir (templates/folder.ts) and
// reports.dir (reports/folder.ts). Hidden entries are left out, a link may lead to another place in
// the folder but never out of it, so a folder Kubernetes mounts from a ConfigMap works, and every
// file and list is bounded before it is read. A problem names the entry relative to the folder,
// never a file's content.
import type { Stats } from "node:fs";
import { opendir, realpath, stat } from "node:fs/promises";
import { sep } from "node:path";
import { printableName } from "./printable.ts";
import { NotRegularFileError, readAtMost } from "./read-file.ts";

/**
 * Why the folder of a setting cannot be used: `at` is the entry the problem is about, relative to
 * the folder, such as `quarterly/template.json`, or "" for the folder itself.
 */
export class OperatorFolderError extends Error {
  readonly at: string;

  constructor(at: string, message: string) {
    super(message);
    this.name = "OperatorFolderError";
    this.at = at;
  }
}

/** A folder a setting names: its real path, and the setting's key for a problem. */
export interface OperatorFolder {
  readonly root: string;
  readonly setting: string;
}

/** `at` as a problem names it: each part printable and short. */
export const shownAt = (...parts: string[]) => parts.map(printableName).join("/");

/** Why a path cannot be read, in words. */
function unreadable(error: unknown, what: "file" | "folder"): string {
  if (error instanceof NotRegularFileError) return "It is not a regular file.";
  const code = (error as NodeJS.ErrnoException).code;
  return code === "ENOENT" ? `The ${what} does not exist.` : `The ${what} cannot be read.`;
}

/**
 * The names in `folder`, at most `max` of them, sorted; a hidden name, starting with `.`, is left
 * out without counting.
 */
export async function namesIn(
  folder: string,
  max: number,
  at: string,
  what: string,
): Promise<string[]> {
  const names: string[] = [];
  let entries;
  try {
    entries = await opendir(folder);
  } catch (error) {
    throw new OperatorFolderError(at, unreadable(error, "folder"));
  }
  try {
    // closed by the loop, also when it stops early
    for await (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      if (names.length === max) {
        throw new OperatorFolderError(
          at,
          `It holds more than ${String(max)} ${what}, the most it may.`,
        );
      }
      names.push(entry.name);
    }
  } catch (error) {
    if (error instanceof OperatorFolderError) throw error;
    throw new OperatorFolderError(at, unreadable(error, "folder"));
  }
  return names.sort();
}

/**
 * The real path of `path`, inside the folder, whether it is a folder, and its bytes: a link may
 * lead to another place in the folder, never out of it.
 */
export async function inside(
  { root, setting }: OperatorFolder,
  path: string,
  at: string,
  what: "file" | "folder" = "file",
): Promise<{ real: string; folder: boolean; size: number }> {
  let real: string;
  let found: Stats;
  try {
    real = await realpath(path);
    found = await stat(real);
  } catch (error) {
    throw new OperatorFolderError(at, unreadable(error, what));
  }
  // a root of "/" ends with the separator already
  if (!real.startsWith(root.endsWith(sep) ? root : root + sep)) {
    throw new OperatorFolderError(at, `It is a link that leads out of ${setting}.`);
  }
  return { real, folder: found.isDirectory(), size: found.size };
}

/** The content of the file `path`, at most `bytes` bytes, or the problem `tooLarge`. */
export async function bytesOf(
  path: string,
  bytes: number,
  at: string,
  tooLarge: string,
): Promise<Uint8Array> {
  let content: Uint8Array;
  try {
    // the path's links are resolved (inside), so a link in its place now is refused
    content = await readAtMost(path, bytes + 1, { follow: false });
  } catch (error) {
    throw new OperatorFolderError(at, unreadable(error, "file"));
  }
  if (content.length > bytes) throw new OperatorFolderError(at, tooLarge);
  return content;
}

/** The UTF-8 text of the file `path`, bounded as bytesOf bounds it. */
export async function textOf(
  path: string,
  bytes: number,
  at: string,
  tooLarge: string,
): Promise<string> {
  const content = await bytesOf(path, bytes, at, tooLarge);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(content);
  } catch {
    throw new OperatorFolderError(at, "The file is not UTF-8 text.");
  }
}

/** The folder `dir`, absolute or from the working folder, that `setting` names. */
export async function openFolder(dir: string, setting: string): Promise<OperatorFolder> {
  try {
    const root = await realpath(dir);
    if (!(await stat(root)).isDirectory()) throw new NotRegularFileError();
    return { root, setting };
  } catch (error) {
    const why =
      error instanceof NotRegularFileError ? "It is not a folder." : unreadable(error, "folder");
    throw new OperatorFolderError("", why);
  }
}
