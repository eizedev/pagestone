// Files that survive a crash and are never overwritten. A file is written and synced under a name
// of its own, then linked to the name that counts: link() makes a name only where there is none, in
// one step, so of two servers one gets it, and nobody ever reads half a file under it. Not every
// volume can do this, so the store tries it before it takes an upload (volumeProblem).
import { link, mkdir, open, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { unusedName } from "./state.ts";

const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code;

/** Whether `error` says that a file or folder does not exist. */
export const isMissing = (error: unknown): boolean => codeOf(error) === "ENOENT";

/** Makes `folder` for the server's user only, on the disk; one that exists stays. Never its parent. */
export async function makeFolder(folder: string): Promise<void> {
  try {
    await mkdir(folder, { mode: 0o700 });
  } catch (error) {
    if (codeOf(error) !== "EEXIST") throw error;
  }
  // also when it was there: another server may have made it just now, not synced yet
  await syncFolder(dirname(folder));
}

/** Removes a file if it can: what stays behind is removed by the next sweep. */
export const discard = (path: string): Promise<void> =>
  rm(path, { force: true }).catch(() => undefined);

/** Writes a new file and waits until it is on the disk; one that fails leaves nothing. */
export async function writeSynced(path: string, content: Uint8Array | string): Promise<void> {
  const file = await open(path, "wx", 0o600);
  try {
    await file.writeFile(content);
    await file.sync();
  } catch (error) {
    await file.close().catch(() => undefined);
    await discard(path);
    throw error;
  }
  await file.close();
}

/** Waits until the names in `folder` are on the disk. Windows syncs no folder and needs none. */
export async function syncFolder(folder: string): Promise<void> {
  if (process.platform === "win32") return;
  const handle = await open(folder, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * Gives the file `part`, which holds `content`, the name `target` as well. False when there is another
 * file of that name, which stays as it is. After any other error the name may be given or not.
 */
export async function nameOnce(part: string, target: string, content: string): Promise<boolean> {
  try {
    await link(part, target);
    return true;
  } catch (error) {
    // a network volume may do it and lose the answer, then name its own file as the one in the way
    if ((await readFile(target, "utf8").catch(() => undefined)) === content) return true;
    if (codeOf(error) === "EEXIST") return false;
    throw error;
  }
}

/** Why the volume of `folder` cannot keep reports safely, in words for its operator; or undefined. */
export async function volumeProblem(folder: string): Promise<string | undefined> {
  const [first, second] = [unusedName(), unusedName()];
  const parts = [first, second].map((name) => join(folder, `${name}.part`)) as [string, string];
  const target = join(folder, `${unusedName()}.probe`);
  let step = "write a file";
  try {
    await writeSynced(parts[0], first);
    await writeSynced(parts[1], second);
    step = "give a file a second name (a hard link)";
    if (!(await nameOnce(parts[0], target, first)))
      return "It says that a new file exists already.";
    if (await nameOnce(parts[1], target, second)) {
      return "It lets a second writer replace a file, so changes could be lost.";
    }
    step = "read a file back";
    if ((await readFile(target, "utf8")) !== first) return "It gives back another file.";
    step = "wait until a folder is on the disk";
    await syncFolder(folder);
    return undefined;
  } catch (error) {
    if (codeOf(error) === "ENOSPC") return "It has no room left.";
    return `It cannot ${step}: ${codeOf(error) ?? "an error"}.`;
  } finally {
    for (const path of [...parts, target]) await discard(path);
  }
}
