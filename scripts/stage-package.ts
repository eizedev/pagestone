// Builds the npm package, packs it and installs the tarball in a clean folder, as people will
// install it. CI runs it on every pull request; the release workflow runs it before it publishes
// (RELEASING.md). It prints what the tarball holds and its integrity, and fails when the tarball
// holds a file that does not belong in it or a module that does not load under plain Node.js.
//
//   node scripts/stage-package.ts               # the tarball is removed at the end
//   node scripts/stage-package.ts --out <dir>   # the tarball stays in <dir>
//
// In GitHub Actions it writes `file` and `integrity` to the step's outputs.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildPackage } from "./build.ts";

/** The files outside dist/ the package carries: npm adds package.json, README and LICENSE itself. */
const TOP_LEVEL = ["package.json", "README.md", "LICENSE"];
/** What the release build writes into dist/: modules, their type declarations, stylesheets, templates. */
const BUILT = /^dist\/.+(\.js|\.d\.ts|\.css|\.liquid)$/;

/** Each path of the tarball that does not belong in it, and an empty dist/. */
export function packProblems(paths: readonly string[]): string[] {
  const problems = paths
    .filter((path) => !TOP_LEVEL.includes(path) && !BUILT.test(path))
    .map((path) => `${path} does not belong in the package`);
  if (!paths.some((path) => path.endsWith(".js"))) problems.push("dist/ holds no module");
  return problems;
}

const root = fileURLToPath(new URL("../", import.meta.url));

/** Runs a command in a folder and returns its standard output; a failure ends the script. */
function run(command: string, args: string[], cwd: string): string {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    // npm is a script on Windows, which only a shell starts
    shell: process.platform === "win32",
  });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed in ${cwd}`);
  return result.stdout;
}

interface Packed {
  filename: string;
  files: { path: string }[];
}

async function stage(out: string): Promise<void> {
  buildPackage();

  // .npmrc runs no lifecycle scripts, so npm pack runs no build of its own: the build ran above
  mkdirSync(out, { recursive: true });
  // npm 10 prints an array, npm 12 an object keyed by package name: one entry either way
  const report = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", out], root)) as
    Packed[] | Record<string, Packed>;
  const packed = Object.values(report)[0];
  if (packed === undefined) throw new Error("npm pack reported no tarball");
  const tarball = join(out, packed.filename);
  const paths = packed.files.map((file) => file.path).sort();
  const integrity = `sha512-${createHash("sha512").update(readFileSync(tarball)).digest("base64")}`;
  console.log(`${packed.filename}, ${String(paths.length)} files, ${integrity}`);
  for (const path of paths) console.log(`  ${path}`);
  const problems = packProblems(paths);
  if (problems.length > 0) throw new Error(problems.join("\n"));

  // a folder of its own, outside the repository, so nothing resolves from the repository's
  // node_modules; installed as a user installs it
  const clean = mkdtempSync(join(tmpdir(), "pagestone-stage-"));
  try {
    writeFileSync(join(clean, "package.json"), JSON.stringify({ private: true, type: "module" }));
    run("npm", ["install", tarball, "--ignore-scripts", "--no-audit", "--no-fund"], clean);
    const installed = join(clean, "node_modules", "pagestone");
    const manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8")) as {
      version: string;
      bin?: Record<string, string>;
    };
    const expected = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
      version: string;
    };
    if (manifest.version !== expected.version) {
      throw new Error(`installed ${manifest.version}, package.json says ${expected.version}`);
    }
    // each command names a file the package holds; the pull request that adds the command line
    // runs it here as people run it
    for (const [name, target] of Object.entries(manifest.bin ?? {})) {
      if (!paths.includes(target.replace(/^\.\//, ""))) {
        throw new Error(`bin ${name} names ${target}, which the package does not hold`);
      }
    }
    // every module loads under plain Node.js: Node.js strips no types in node_modules, so a .ts
    // import the build left behind fails here. A module that does work on import, such as a
    // command line or a server, is left out here once it exists.
    for (const path of paths.filter((p) => p.endsWith(".js"))) {
      await import(pathToFileURL(join(installed, path)).href);
    }
    console.log(
      `Installed in a clean folder; ${String(paths.filter((p) => p.endsWith(".js")).length)} modules load.`,
    );
  } finally {
    rmSync(clean, { recursive: true, force: true });
  }

  if (process.env.GITHUB_OUTPUT !== undefined) {
    appendFileSync(process.env.GITHUB_OUTPUT, `file=${packed.filename}\nintegrity=${integrity}\n`);
  }
}

// Run as a script, not when the test imports it (scripts/doc-images.ts says why not import.meta.main).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const flag = process.argv.indexOf("--out");
  const keep = flag === -1 ? undefined : process.argv[flag + 1];
  if (flag !== -1 && (keep === undefined || keep.startsWith("-"))) {
    throw new Error("--out needs a folder");
  }
  const out = keep === undefined ? mkdtempSync(join(tmpdir(), "pagestone-pack-")) : resolve(keep);
  try {
    await stage(out);
  } finally {
    if (keep === undefined) rmSync(out, { recursive: true, force: true });
  }
}
