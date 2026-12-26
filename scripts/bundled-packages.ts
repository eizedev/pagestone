// The packages inside the builds of Mermaid and ECharts that Pagestone carries. Each build is one
// minified file and names none of them to a scanner. Syft and Grype list a package by its
// package.json, so the build (scripts/build.ts) writes one for each below the file: with these, the
// SBOM and the vulnerability scan of the image cover them. Pagestone itself never reads them, and
// their folder is no node_modules, so Node.js resolves no package to it.
//
// The packages are the dependencies of the library, which npm installs with it. Both libraries name
// exact versions, so those are the ones in the file. Code a library copied from another project is
// no dependency: its notices name it, so compare them with this list on each update.
//
//   node scripts/bundled-packages.ts   prints each as "name version", for the check of the SBOM
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BUNDLED_LIBRARIES } from "../src/engine/version.ts";

type Library = (typeof BUNDLED_LIBRARIES)[number];

/** A package a build holds code of. */
export interface Bundled {
  readonly name: string;
  readonly version: string;
  readonly licence: string;
  /** Its folder in node_modules. */
  readonly dir: string;
}

/** The packages the build of a library holds besides the library itself, by name. */
export function bundledPackages(nodeModules: string, library: Library): Bundled[] {
  const found = new Map<string, Bundled>();
  const visit = (dir: string) => {
    const { dependencies = {} } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };
    for (const [name, wanted] of Object.entries(dependencies)) {
      const nested = join(dir, "node_modules", name);
      const installed = existsSync(nested) ? nested : join(nodeModules, name);
      const { version, license } = JSON.parse(
        readFileSync(join(installed, "package.json"), "utf8"),
      ) as { version: string; license?: unknown };
      // with a range, the version in the library's file could be another one than npm installs
      if (version !== wanted) {
        throw new Error(
          `${name} is installed as ${version}, and ${dir} asks for "${wanted}": the version ` +
            `inside the build of ${library} is not known (scripts/bundled-packages.ts, header).`,
        );
      }
      if (typeof license !== "string") throw new Error(`${name} ${version} names no licence.`);
      // npm may install one version twice, below two packages
      const id = `${name}@${version}`;
      if (found.has(id)) continue;
      found.set(id, { name, version, licence: license, dir: installed });
      visit(installed);
    }
  };
  visit(join(nodeModules, library));
  return [...found.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** The manifest of each package inside the carried builds, by its path in the package. */
export function bundledManifests(nodeModules: string): Map<string, object> {
  return new Map(
    BUNDLED_LIBRARIES.flatMap((library) =>
      bundledPackages(nodeModules, library).map(({ name, version, licence }) => [
        // one folder per version, as a build may hold two
        `dist/vendor/${library}/bundled/${name.replace("/", "+")}@${version}/package.json`,
        {
          name,
          version,
          license: licence,
          description: `Part of the build of ${library} that Pagestone carries; no package of its own.`,
        },
      ]),
    ),
  );
}

if (import.meta.main) {
  const nodeModules = join(dirname(fileURLToPath(import.meta.url)), "../node_modules");
  for (const library of BUNDLED_LIBRARIES) {
    for (const { name, version } of bundledPackages(nodeModules, library)) {
      console.log(`${name} ${version}`);
    }
  }
}
