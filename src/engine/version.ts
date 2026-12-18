// The version of Pagestone, as every interface reports it: `pagestone --version`, the REST API's
// OpenAPI document. And the versions of the libraries it carries itself in dist/vendor/ (VENDORED
// in scripts/build.ts), which the server's started line names.
import { existsSync, readFileSync } from "node:fs";

/**
 * The libraries whose builds the package carries, by their npm names.
 * @internal exported for scripts/build.ts, which writes the manifest of each
 */
export const BUNDLED_LIBRARIES = ["echarts", "mermaid"] as const;

export type BundledVersions = Record<(typeof BUNDLED_LIBRARIES)[number], string>;

const versionIn = (manifest: URL) =>
  (JSON.parse(readFileSync(manifest, "utf8")) as { version: string }).version;

/** The version of the package this file belongs to: package.json is two folders up in src/ and dist/. */
export function packageVersion(): string {
  return versionIn(new URL("../../package.json", import.meta.url));
}

/** Whether this file runs from the repository's src/, which has no copies of the libraries. */
const inRepository = import.meta.url.endsWith("/src/engine/version.ts");

/**
 * The manifest of a carried library: the one the build writes beside its files in dist/vendor/,
 * or, in the repository, the devDependency's. An installed package never reads another copy of the
 * library, such as one the installing project has.
 */
function bundledManifest(name: string): URL {
  const carried = new URL(`../vendor/${name}/package.json`, import.meta.url);
  if (existsSync(carried)) return carried;
  if (inRepository) return new URL(import.meta.resolve(`${name}/package.json`));
  throw new Error(`The package lacks the manifest of ${name}, dist/vendor/${name}/package.json.`);
}

/** The version of each library the package carries. */
export function bundledVersions(): BundledVersions {
  return Object.fromEntries(
    BUNDLED_LIBRARIES.map((name) => [name, versionIn(bundledManifest(name))]),
  ) as BundledVersions;
}
