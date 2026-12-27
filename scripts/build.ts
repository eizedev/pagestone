// The release build (npm run build): src/ into a fresh dist/, as the npm package holds it. tsc
// compiles the TypeScript (tsconfig.build.json, which leaves out the modules only scripts/ reads);
// every other file of src/, such as the generated token stylesheet, is copied beside it, since tsc
// copies nothing. dist/ starts empty: tsc leaves the output of deleted sources behind. The files of
// a dependency the package carries itself (VENDORED) are copied into dist/vendor/; ECharts' build
// gets plainNames on the way (src/engine/charts/echarts/plain-names.ts), and Mermaid's build the
// licences of the packages it holds (scripts/mermaid-licences.ts). scripts/stage-package.ts and the
// growth guard's package budget build through here.
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { plainNames } from "../src/engine/charts/echarts/plain-names.ts";
import { BUNDLED_LIBRARIES } from "../src/engine/version.ts";
import { bundledManifests } from "./bundled-packages.ts";
import { MERMAID_LICENCES, mermaidLicences } from "./mermaid-licences.ts";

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

/**
 * The files of dependencies the package carries itself, from node_modules/ into the package, with
 * their licences. Mermaid's browser build and ECharts' ESM build are each one self-contained file,
 * and the engine reads only that (pdf/chromium/mermaid-page.ts, charts/echarts/library.ts); the
 * whole dependencies would add about 27 MiB and 38 packages (Mermaid) and 66 MiB (ECharts,
 * #226) to every installation. Both stay devDependencies, so updates and advisories still reach
 * the repository. The growth guard counts these files apart from the package's own.
 */
export const VENDORED: readonly {
  readonly from: string;
  readonly to: string;
  /** A change the copy gets, which fails the build when it does not fit the file. */
  readonly patch?: (source: string) => string;
}[] = [
  { from: "mermaid/dist/mermaid.min.js", to: "dist/vendor/mermaid/mermaid.min.js" },
  { from: "mermaid/LICENSE", to: "dist/vendor/mermaid/LICENSE" },
  { from: "mermaid/THIRD_PARTY_NOTICES", to: "dist/vendor/mermaid/THIRD_PARTY_NOTICES" },
  {
    from: "echarts/dist/echarts.esm.min.mjs",
    to: "dist/vendor/echarts/echarts.esm.min.mjs",
    patch: plainNames,
  },
  { from: "echarts/LICENSE", to: "dist/vendor/echarts/LICENSE" },
  { from: "echarts/NOTICE", to: "dist/vendor/echarts/NOTICE" },
  // code from d3, which ECharts' LICENSE names and points to this file for
  { from: "echarts/licenses/LICENSE-d3", to: "dist/vendor/echarts/licenses/LICENSE-d3" },
  // ECharts' build holds zrender, under a licence of its own
  { from: "zrender/LICENSE", to: "dist/vendor/echarts/zrender-LICENSE" },
];

/** The manifests of the packages inside the carried libraries, by their path in the package. */
const BUNDLED_MANIFESTS = bundledManifests(join(root, "node_modules"));

/**
 * The manifest of each carried library beside its files: its name, version and licence, from the
 * installed devDependency. The server's started line reads the version (engine/version.ts), and
 * SBOM tools and scanners such as Syft and Grype find the library by it, which they cannot in a
 * minified file. The packages inside a library get one each too (scripts/bundled-packages.ts).
 */
function writeManifests(): void {
  for (const name of BUNDLED_LIBRARIES) {
    const installed = join(root, "node_modules", name, "package.json");
    const { version, license } = JSON.parse(readFileSync(installed, "utf8")) as {
      version: unknown;
      license: unknown;
    };
    if (typeof version !== "string" || typeof license !== "string") {
      throw new Error(`${installed} names no version or no licence as text`);
    }
    const description = `The build of ${name} that Pagestone carries; no package of its own.`;
    writeManifest(`dist/vendor/${name}/package.json`, { name, version, license, description });
  }
  for (const [path, manifest] of BUNDLED_MANIFESTS) writeManifest(path, manifest);
}

function writeManifest(path: string, manifest: object): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), `${JSON.stringify(manifest, null, 2)}\n`);
}

/**
 * Every file the package carries from dependencies: the copied files, the manifests and the
 * licences of the packages inside Mermaid's build.
 */
export const CARRIED: readonly string[] = [
  ...VENDORED.map(({ to }) => to),
  ...BUNDLED_LIBRARIES.map((name) => `dist/vendor/${name}/package.json`),
  ...BUNDLED_MANIFESTS.keys(),
  MERMAID_LICENCES,
];

export function buildPackage(): void {
  rmSync(dist, { recursive: true, force: true });
  const tsc = releaseTsc([], "inherit");
  if (tsc.status !== 0) throw new Error("tsc -p tsconfig.build.json failed");
  cpSync(src, dist, {
    recursive: true,
    filter: (path) => !path.endsWith(".ts"),
  });
  for (const { from, to, patch } of VENDORED) {
    mkdirSync(dirname(join(root, to)), { recursive: true });
    const source = join(root, "node_modules", from);
    if (patch === undefined) cpSync(source, join(root, to));
    else writeFileSync(join(root, to), patch(readFileSync(source, "utf8")));
  }
  writeManifests();
  writeFileSync(join(root, MERMAID_LICENCES), mermaidLicences(join(root, "node_modules")));
}

if (import.meta.main) buildPackage();
