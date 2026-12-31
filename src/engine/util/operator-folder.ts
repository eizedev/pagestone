// Reading a folder of the operator's that a setting names: templates.dir (templates/folder.ts) and
// reports.dir (reports/folder.ts). Hidden entries are left out, a link may lead to another place in
// the folder but never out of it, so a folder Kubernetes mounts from a ConfigMap works, and every
// file is bounded before it is read. A problem names the entry relative to the folder,
// never a file's content.
import type { Stats } from "node:fs";
import { access, constants, opendir, realpath, stat } from "node:fs/promises";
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

/** An entry of a setting's folder that cannot be used, or that is over the folder's limits. */
export interface BrokenEntry {
  /** The entry, or the file in it the problems are about, relative to the folder, as a message shows it. */
  readonly file: string;
  /** The name a request would pick it by, unless the entry's name gives none. */
  readonly name: string | undefined;
  /** Every problem, with its place in the file as a JSON Pointer, "" for the file itself. */
  readonly problems: readonly { readonly path: string; readonly message: string }[];
  /** For an entry over the number the folder may hold: that number. */
  readonly most?: number;
}

/** What the entries of an operator's folder are, and what each is on the disk. */
const ON_DISK = Object.freeze({ reports: "file", templates: "folder" });

/**
 * The problems of the broken entries of `setting` for the operator, each with its file and its place
 * in it. Those over the number the folder may hold share
 * one, since nothing bounds how many there are.
 */
export function brokenProblems(
  broken: readonly BrokenEntry[],
  setting: string,
  what: keyof typeof ON_DISK,
) {
  const problems = broken
    .filter(({ most }) => most === undefined)
    .flatMap(({ file, problems }) =>
      problems.map(({ path, message }) => ({
        source: `${setting}, ${file}${path === "" ? "" : ` at ${path}`}`,
        message,
      })),
    );
  const over = broken.filter(({ most }) => most !== undefined);
  const [first] = over;
  if (first === undefined) return problems;
  const unit = ON_DISK[what];
  const count = over.length === 1 ? `1 ${unit} is` : `${String(over.length)} ${unit}s are`;
  const message = `The folder holds more than ${String(first.most)} ${what}: ${count} not loaded, by name from ${first.file} on.`;
  return [...problems, { source: setting, message }];
}

/** The entry `file` that is over the `most` entries its folder may hold. */
export const overMost = (
  file: string,
  name: string | undefined,
  most: number,
  what: string,
): BrokenEntry => {
  const message = `It is not loaded: the folder holds more than ${String(most)} ${what}.`;
  return { file, name, problems: [{ path: "", message }], most };
};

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

/** The names in `folder`, sorted; a hidden name, starting with `.`, is left out. */
export async function namesIn(folder: string, at: string): Promise<string[]> {
  const names: string[] = [];
  let entries;
  try {
    entries = await opendir(folder);
  } catch (error) {
    throw new OperatorFolderError(at, unreadable(error, "folder"));
  }
  try {
    for await (const entry of entries) {
      if (!entry.name.startsWith(".")) names.push(entry.name);
    }
  } catch (error) {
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

/**
 * The folder `dir`, absolute or from the working folder, that `setting` names. It has to let its
 * files be read too: a list of names is not enough.
 */
export async function openFolder(dir: string, setting: string): Promise<OperatorFolder> {
  let root: string;
  try {
    root = await realpath(dir);
    if (!(await stat(root)).isDirectory()) throw new NotRegularFileError();
  } catch (error) {
    const why =
      error instanceof NotRegularFileError ? "It is not a folder." : unreadable(error, "folder");
    throw new OperatorFolderError("", why);
  }
  try {
    await access(root, constants.X_OK);
  } catch {
    throw new OperatorFolderError(
      "",
      "The folder can be listed, but its files cannot be read: it lacks the execute permission.",
    );
  }
  return { root, setting };
}
