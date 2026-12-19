// Where Chromium keeps its files: each browser gets a fresh folder in the system's temporary
// folder, a process folder of kind `print-browser` (util/process-folders.ts), with Chromium's
// profile, its own temporary files and Playwright's artifacts in it. Playwright removes the folders
// it creates itself, but only while Node.js runs: after a SIGKILL or an out-of-memory kill of
// Node.js, they stay, and so do Chromium's own temporary files. So the engine creates the folder,
// removes it when its browser closes or crashes, and before it starts a browser removes the
// folders of processes that no longer run. A browser whose Node.js was killed ends on its own a
// moment later and may write into its folder as it ends; a folder removed in that moment can come
// back, and the next browser's start removes it.
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createProcessFolder, removeFolder } from "../../util/process-folders.ts";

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

/** A fresh folder for one browser; only this user may open it. */
export async function createBrowserFolder(): Promise<BrowserFolder> {
  const path = await createProcessFolder("print-browser");
  const folder = {
    path,
    profile: join(path, "profile"),
    artifacts: join(path, "artifacts"),
    temp: join(path, "temp"),
  };
  try {
    await mkdir(folder.artifacts);
    await mkdir(folder.temp);
  } catch (error) {
    await removeFolder(path);
    throw error;
  }
  return folder;
}
