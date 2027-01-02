// The files the commands `example`, `template new` and `template example` write: each only where none
// is, and all of them or none.
import { lstat, mkdir, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { readExampleFile } from "../engine/index.ts";
import { unwritable } from "./files.ts";
import { fileError, type CliError } from "./problems.ts";

/** A file to write: its path, and the file of examples/ it is a copy of. */
export interface NewFile {
  readonly path: string;
  readonly from: string;
}

const LIST = new Intl.ListFormat("en-GB");

/** Whether something is at `path`, whatever it is. */
export const isThere = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => true,
    () => false,
  );

const exists = (paths: readonly string[], hint: string): CliError =>
  fileError(
    "file-exists",
    `${LIST.format(paths)} ${paths.length === 1 ? "is" : "are"} already there. No file was replaced.`,
    hint,
  );

/** Refuses to go on when something is at one of `paths`; `hint` says what to do then. */
export async function refuseExisting(paths: readonly string[], hint: string): Promise<void> {
  const found = await Promise.all(paths.map(isThere));
  const there = paths.filter((_, index) => found[index]);
  if (there.length > 0) throw exists(there, hint);
}

/** Makes `folder` and those above it that are missing; returns the ones it made, the upper first. */
async function makeFolder(folder: string): Promise<string[]> {
  if (await isThere(folder)) return [];
  const above = await makeFolder(dirname(folder));
  await mkdir(folder);
  return [...above, folder];
}

/**
 * Writes `files`, each only where none is, also when one appears meanwhile, and makes the folders
 * they lie in. When one cannot be written, such as on a full disk, what was written and made before
 * it is removed. A JSON file names its schema under `schemaBase`; `hint` says what to do about a file
 * that is there.
 */
export async function writeFiles(
  files: readonly NewFile[],
  schemaBase: string,
  hint: string,
): Promise<void> {
  // all are read before the first is written: a broken installation writes nothing
  const contents = files.map(({ path, from }) => ({
    path,
    bytes: readExampleFile(from, schemaBase),
  }));
  const written: string[] = [];
  const folders: string[] = [];
  const undo = async () => {
    for (const path of written) await rm(path, { force: true }).catch(() => undefined);
    // the deepest first, and only an empty one: what somebody else put there stays
    for (const folder of folders.reverse()) await rmdir(folder).catch(() => undefined);
  };
  for (const { path, bytes } of contents) {
    try {
      folders.push(...(await makeFolder(dirname(path))));
      await writeFile(path, bytes, { flag: "wx" });
    } catch (error) {
      const taken = (error as NodeJS.ErrnoException).code === "EEXIST";
      // a file that was there is somebody's own; a broken one is ours, and may not exist
      if (!taken) written.push(path);
      await undo();
      throw taken ? exists([path], hint) : unwritable(path, error);
    }
    written.push(path);
  }
}
