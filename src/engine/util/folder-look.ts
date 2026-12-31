// A look at an operator's folder that reads no file: what the system says of each, so a server sees
// that something changed (docs/concepts/folders.md). Two looks that give the same text saw the same
// files. It looks where the readers read, in the folder and in the folders in it, and says
// of what it cannot reach why, so that a change is seen as well.
import { createHash } from "node:crypto";
import { opendir, realpath, stat } from "node:fs/promises";
import { join } from "node:path";

const codeOf = (error: unknown): string => (error as NodeJS.ErrnoException).code ?? "an error";

/** The names in `path` that are not hidden, sorted, or the system's error. */
async function names(path: string): Promise<readonly string[] | string> {
  const found: string[] = [];
  try {
    for await (const { name } of await opendir(path)) {
      if (!name.startsWith(".")) found.push(name);
    }
  } catch (error) {
    return codeOf(error);
  }
  return found.sort();
}

/** Calls `see` with what the system says of each entry of `path`, down to `depth` folders in it. */
async function walk(path: string, depth: number, see: (...facts: unknown[]) => void) {
  const found = await names(path);
  if (typeof found === "string") {
    see(found);
    return;
  }
  for (const name of found) {
    const at = join(path, name);
    try {
      // the real path: Kubernetes puts a new version in place by turning a link
      const real = await realpath(at);
      const stats = await stat(real, { bigint: true });
      if (stats.isDirectory()) {
        // its times change with files no reader reads: its entries say what matters
        see(name, real);
        if (depth > 0) await walk(real, depth - 1, see);
      } else {
        see(name, real, stats.size, stats.mtimeNs, stats.ctimeNs);
      }
    } catch (error) {
      see(name, codeOf(error));
    }
  }
}

/** What a look at the folders `dirs` sees, as a short text; an empty name is no folder. */
export async function lookAt(dirs: readonly string[]): Promise<string> {
  const hash = createHash("sha256");
  for (const dir of dirs.filter(Boolean)) {
    hash.update(`${JSON.stringify(dir)}\n`);
    await walk(dir, 1, (...facts) => hash.update(`${JSON.stringify(facts.map(String))}\n`));
  }
  return hash.digest("hex");
}
