// Folders a process keeps in the system's temporary folder, such as a browser's profile or the
// server's jobs, named after the host and the process: `<kind>-<host>-<process id>-<random>`. The
// process removes its folder when it ends normally; after a SIGKILL or an out-of-memory kill the
// folder stays, so the next process that makes a folder of that kind first removes the folders of
// processes that no longer run.
//
// One shared folder cleared at start would take the files of another process that runs at the
// same time, such as the command line beside the service. A folder is left behind when its process
// no longer runs on this host; the host name in the folder's name keeps containers that share the
// temporary folder from taking each other's. Containers that share both the folder and the host
// name could still take each other's, such as two whose servers are both process 1; give them
// distinct host names.
import { lstat, mkdtemp, readdir, rm } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";

/** The kinds of folder, each the start of its folders' names. */
export type FolderKind = "print-browser" | "report-jobs";

/**
 * The start of the names of a host's folders of `kind`, the host in characters every folder name
 * may hold.
 * @internal exported for its tests
 */
export const folderStart = (kind: FolderKind, host = hostname()): string =>
  `${kind}-${host.replace(/[^A-Za-z0-9.]/g, "_")}-`;

/**
 * The folders this process made. A folder named after this process's id that it did not make is
 * left behind too: a restarted container's server is often process 1 again, on the same host.
 */
const made = new Set<string>();

/** How many folders are being made: one is on disk before its path is in `made`. */
let making = 0;

/** Whether the process `pid` runs: it may run as another user, which only denies the signal. */
function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Whether `name` in `parent` is a folder of `kind` this user left behind: a folder, no link,
 * created by this user on this host, for a process that no longer runs.
 */
async function leftBehind(kind: FolderKind, parent: string, name: string): Promise<boolean> {
  const start = folderStart(kind);
  const pid = /^(\d+)-/.exec(name.slice(start.length))?.[1];
  if (!name.startsWith(start) || pid === undefined) return false;
  // this process's own: those it made or is making stay; another process's while it runs
  const own = Number(pid) === process.pid;
  if (own ? making > 0 || made.has(join(parent, name)) : runs(Number(pid))) return false;
  const stats = await lstat(join(parent, name));
  return stats.isDirectory() && (process.getuid === undefined || stats.uid === process.getuid());
}

/** Removes the folders of `kind` that processes which no longer run left in the temporary folder. */
export async function removeLeftFolders(kind: FolderKind): Promise<void> {
  const parent = tmpdir();
  const names = await readdir(parent).catch(() => []);
  for (const name of names) {
    if (await leftBehind(kind, parent, name).catch(() => false)) {
      await removeFolder(join(parent, name));
    }
  }
}

/** A fresh folder of `kind` for this process; mkdtemp makes it with mode 0700. */
export async function createProcessFolder(kind: FolderKind): Promise<string> {
  making += 1;
  try {
    const path = await mkdtemp(join(tmpdir(), `${folderStart(kind)}${String(process.pid)}-`));
    made.add(path);
    return path;
  } finally {
    making -= 1;
  }
}

/** Removes a folder; a file another process still holds is tried again a few times. */
export async function removeFolder(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  made.delete(path);
}
