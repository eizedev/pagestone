// A manifest for each package inside Mermaid's browser build. A minified file names none of them to a
// scanner; Syft and Grype list a package in an image by its package.json, so with these the image's
// SBOM and its vulnerability scan cover them. The build (scripts/build.ts) writes them below the
// bundle, from the same list as the licences (scripts/mermaid-licences.ts). No program reads them:
// their folder is no node_modules, so Node.js never resolves a package to it.
import { mermaidEntries } from "./mermaid-licences.ts";
import { bundledPackages, type Bundled } from "./mermaid-packages.ts";

/** The manifest's path in the package: one folder per version, as the build may hold two. */
const pathOf = ({ name, version }: Bundled): string =>
  `dist/vendor/mermaid/bundled/${name.replace("/", "+")}@${version}/package.json`;

/** Where the package carries the manifests, for the Mermaid installed in `nodeModules`. */
export function bundledManifestPaths(nodeModules: string): string[] {
  return bundledPackages(nodeModules).map(pathOf);
}

/** The manifests by their path in the package. */
export function bundledManifests(nodeModules: string): Map<string, object> {
  return new Map(
    mermaidEntries(nodeModules).map(({ name, version, licence }) => [
      pathOf({ name, version }),
      {
        name,
        version,
        license: licence,
        description: "Part of the build of mermaid that Pagestone carries; no package of its own.",
      },
    ]),
  );
}
