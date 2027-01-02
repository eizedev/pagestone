// Reading a folder or a file of the operator's that a setting names: templates.dir
// (templates/folder.ts), reports.dir (reports/folder.ts) and fonts.dir (fonts/folder.ts). Hidden entries are left out, a link
// may lead to another place in the folder but never out of it, so a folder Kubernetes mounts from a
// ConfigMap works, and every file is bounded before it is read. A problem names the entry relative
// to the folder, never a file's content.
import type { Stats } from "node:fs";
import { access, constants, opendir, realpath, stat } from "node:fs/promises";
import { basename, sep } from "node:path";
import { printableName } from "./printable.ts";
import { NotRegularFileError, passes, readAtMost } from "./read-file.ts";

/**
 * Why the folder of a setting cannot be used: `at` is the entry the problem is about, relative to
 * the folder, such as `quarterly/template.json`, or "" for the folder itself.
 */
export class OperatorFolderError extends Error {
  readonly at: string;
  /** Whether the cause may be gone at the next try, with the same files: BrokenEntry.passing. */
  readonly passing: boolean;

  constructor(at: string, message: string, passing = false) {
    super(message);
    this.name = "OperatorFolderError";
    this.at = at;
    this.passing = passing;
  }
}

/** An entry of a setting's folder that cannot be used, or that is over the folder's limits. */
export interface BrokenEntry {
  /**
   * The entry, or the file in it the problems are about, relative to the folder, as a message shows
   * it; "" for the folder itself (isFolder).
   */
  readonly file: string;
  /** The name a request would pick it by, unless the entry's name gives none. */
  readonly name: string | undefined;
  /** Every problem, with its place in the file as a JSON Pointer, "" for the file itself. */
  readonly problems: readonly { readonly path: string; readonly message: string }[];
  /** For an entry over the number the folder may hold: that number. */
  readonly most?: number;
  /** For a folder of reports that cannot be read: its name, the first part of theirs. */
  readonly area?: string;
  /**
   * Whether the same files may be fine at the next try, as after a trial render on a busy machine
   * or an error of the disk: a server that looks at its folders again tries them again.
   */
  readonly passing?: boolean;
  /** For a report somebody uploaded, whose correction is theirs, not the operator's. */
  readonly uploaded?: boolean;
}

/** Whether `broken` is the folder itself, which could not be read, and no entry in it. */
export const isFolder = ({ file }: BrokenEntry): boolean => file === "";

/** Whether the entry `broken` is the one of `name`, or the folder it would be in. */
const isOf = ({ name, area }: BrokenEntry, wanted: string): boolean =>
  name === wanted || (area !== undefined && wanted.startsWith(`${area}/`));

/** The broken entry a request for `name` meets, or undefined. */
export const brokenNamed = (broken: readonly BrokenEntry[], name: string) =>
  broken.find((entry) => isOf(entry, name));

/** The names of `last`, what a folder held before, that the entry `broken` keeps as they were. */
export const lastOf = (broken: BrokenEntry, last: Readonly<Record<string, unknown>>): string[] =>
  Object.keys(last).filter((name) => isOf(broken, name));

/** `error` as the broken entry `name`, or thrown on when it is none of the folder. */
export function brokenBy(error: unknown, name: string | undefined): BrokenEntry {
  if (!(error instanceof OperatorFolderError)) throw error;
  const { at: file, message, passing } = error;
  return { file, name, problems: [{ path: "", message }], ...(passing && { passing }) };
}

/**
 * `entries` with those in `last` first: a new one never pushes one that printed before over a limit.
 */
export const knownFirst = <T>(
  entries: readonly T[],
  last: Readonly<Record<string, unknown>>,
  nameOf: (entry: T) => string | undefined,
): T[] => {
  const known = (entry: T) => Object.hasOwn(last, nameOf(entry) ?? "");
  return [...entries.filter(known), ...entries.filter((entry) => !known(entry))];
};

/** The entries of `found` in the order of their names, frozen, in a map without a prototype. */
export const byName = <T>(found: ReadonlyMap<string, T>): Readonly<Record<string, T>> =>
  Object.freeze(
    Object.assign(
      Object.create(null) as Record<string, T>,
      Object.fromEntries([...found].sort(([a], [b]) => (a < b ? -1 : 1))),
    ),
  );

/** What the entries of an operator's folder are, and what each is on the disk. */
const ON_DISK = Object.freeze({ fonts: "file", reports: "file", templates: "folder" });

/**
 * The problems of the broken entries of `setting` for the operator, each with its file and its place
 * in it, and that it still prints where `prints` says so. Those over the number the folder may hold
 * share one, since nothing bounds how many there are.
 */
export function brokenProblems(
  broken: readonly BrokenEntry[],
  setting: string,
  what: keyof typeof ON_DISK,
  prints: (entry: BrokenEntry) => boolean,
) {
  const problems = broken
    .filter(({ most }) => most === undefined)
    .flatMap((entry) =>
      entry.problems.map(({ path, message }) => ({
        source: `${setting}${isFolder(entry) ? "" : `, ${entry.file}`}${path === "" ? "" : ` at ${path}`}`,
        message: prints(entry) ? `${message} Its last good state still prints.` : message,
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

/** The problem of the entry `at` whose path cannot be read, in words. */
function unreadable(at: string, error: unknown, what: "file" | "folder"): OperatorFolderError {
  if (error instanceof NotRegularFileError) {
    return new OperatorFolderError(at, "It is not a regular file.");
  }
  const { code = "" } = error as NodeJS.ErrnoException;
  const why = code === "ENOENT" ? "does not exist" : "cannot be read";
  return new OperatorFolderError(at, `The ${what} ${why}.`, passes(error));
}

/** The names in `folder`, sorted; a hidden name, starting with `.`, is left out. */
export async function namesIn(folder: string, at: string): Promise<string[]> {
  const names: string[] = [];
  let entries;
  try {
    entries = await opendir(folder);
  } catch (error) {
    throw unreadable(at, error, "folder");
  }
  try {
    for await (const entry of entries) {
      if (!entry.name.startsWith(".")) names.push(entry.name);
    }
  } catch (error) {
    throw unreadable(at, error, "folder");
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
    throw unreadable(at, error, what);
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
    throw unreadable(at, error, "file");
  }
  if (content.length > bytes) throw new OperatorFolderError(at, tooLarge);
  return content;
}

/**
 * The content of the one file a setting names, at most `bytes` bytes, and its name as a problem shows
 * it, without the folder. A link is followed wherever it leads: the operator named the path.
 */
export async function fileBytes(
  path: string,
  bytes: number,
  tooLarge: string,
): Promise<{ file: string; content: Uint8Array }> {
  const file = shownAt(basename(path));
  let real: string;
  try {
    real = await realpath(path);
  } catch (error) {
    throw unreadable(file, error, "file");
  }
  return { file, content: await bytesOf(real, bytes, file, tooLarge) };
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
    if (!(error instanceof NotRegularFileError)) throw unreadable("", error, "folder");
    throw new OperatorFolderError("", "It is not a folder.");
  }
  try {
    await access(root, constants.R_OK);
  } catch (error) {
    throw unreadable("", error, "folder");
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
