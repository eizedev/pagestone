// The release build (npm run build): src/ into a fresh dist/, as the npm package holds it. tsc
// compiles the TypeScript (tsconfig.build.json, which leaves out the design tokens' source, read
// only by scripts/tokens.ts); every other file of src/, such as the generated token stylesheet,
// is copied beside it, since tsc copies nothing. dist/ starts empty: tsc leaves the output of
// deleted sources behind. scripts/stage-package.ts and the growth guard's package
// budget build through here.
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { cpSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const src = fileURLToPath(new URL("../src/", import.meta.url));
const dist = fileURLToPath(new URL("../dist/", import.meta.url));

/**
 * Runs tsc with the release build's settings and `flags`. Its output goes to the terminal, or
 * comes back as text when `stdio` is "pipe".
 */
export function releaseTsc(
  flags: readonly string[],
  stdio: "inherit" | "pipe",
): SpawnSyncReturns<string> {
  return spawnSync("npx", ["tsc", "-p", "tsconfig.build.json", ...flags], {
    cwd: root,
    encoding: "utf8",
    stdio,
    // npx is a script on Windows, which only a shell starts
    shell: process.platform === "win32",
  });
}

export function buildPackage(): void {
  rmSync(dist, { recursive: true, force: true });
  const tsc = releaseTsc([], "inherit");
  if (tsc.status !== 0) throw new Error("tsc -p tsconfig.build.json failed");
  cpSync(src, dist, {
    recursive: true,
    filter: (path) => !path.endsWith(".ts"),
  });
}

// Run as a script, not when another script imports it (scripts/doc-images.ts says why not
// import.meta.main).
if (process.argv[1] === fileURLToPath(import.meta.url)) buildPackage();
