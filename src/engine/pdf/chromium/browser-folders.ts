// Where Chromium keeps its files: each browser gets a fresh folder in the system's temporary
// folder, named after the process that started it, with Chromium's profile, its own temporary
// files and Playwright's artifacts in it. Playwright removes the folders it creates itself, but
// only while Node.js runs: after a SIGKILL or an out-of-memory kill of Node.js, they stay, and so
// do Chromium's own temporary files. So the engine creates the folder, removes it when its
// browser closes or crashes, and before it starts a browser removes the folders of processes that
// no longer run. A browser whose Node.js was killed ends on its own a moment later and may write
// into its folder as it ends; a folder removed in that moment can come back, and the next
// browser's start removes it.
//
// One shared folder cleared at start would take the files of another engine that runs at the same
// time, such as the command line beside the service. A folder is left behind when its process no
// longer runs on this host; the host name in the folder's name keeps containers that share the
// temporary folder from taking each other's. Containers that share both the folder and the host
// name, but not their process ids, could still take each other's; give them distinct host names.
import { lstat, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";

/** A browser's folder, with the folders Chromium and Playwright get. */
export interface BrowserFolder {
  path: string;
  /** Chromium's profile, the user data directory. */
  profile: string;
  /** Playwright's artifacts, such as downloads, which the print page blocks. */
  artifacts: string;
  /**
   * Chromium's temporary folder, its TMPDIR: its shared memory, which it keeps in files there
   * (`--disable-dev-shm-usage`), and other files it removes only when it ends normally.
   */
  temp: string;
}

/**
 * The start of the folder names of a host's processes, the host in characters every folder name
 * may hold.
 * @internal exported for its tests
 */
export const folderStart = (host = hostname()): string =>
  `print-browser-${host.replace(/[^A-Za-z0-9.]/g, "_")}-`;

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
 * Whether `name` in `parent` is a folder this user left behind: a folder, no link, created by this
 * user on this host, for a process that no longer runs.
 */
async function leftBehind(parent: string, name: string): Promise<boolean> {
  const start = folderStart();
  const pid = /^(\d+)-/.exec(name.slice(start.length))?.[1];
  if (!name.startsWith(start) || pid === undefined) return false;
  if (Number(pid) === process.pid || runs(Number(pid))) return false;
  const stats = await lstat(join(parent, name));
  return stats.isDirectory() && (process.getuid === undefined || stats.uid === process.getuid());
}

/** Removes the folders that processes which no longer run left in the temporary folder. */
export async function removeLeftFolders(): Promise<void> {
  const parent = tmpdir();
  const names = await readdir(parent).catch(() => []);
  for (const name of names) {
    if (await leftBehind(parent, name).catch(() => false)) await removeFolder(join(parent, name));
  }
}

/** A fresh folder for one browser; only this user may open it. */
export async function createBrowserFolder(): Promise<BrowserFolder> {
  const path = await mkdtemp(join(tmpdir(), `${folderStart()}${String(process.pid)}-`));
  const folder = {
    path,
    profile: join(path, "profile"),
    artifacts: join(path, "artifacts"),
    temp: join(path, "temp"),
  };
  await mkdir(folder.artifacts);
  await mkdir(folder.temp);
  return folder;
}

/** Removes a browser's folder; a file Chromium still holds is tried again a few times. */
export async function removeFolder(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
}
