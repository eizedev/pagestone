// The licences of the packages inside Mermaid's browser build. dist/vendor/mermaid/mermaid.min.js is
// one file that holds code of Mermaid's dependencies, such as elkjs, cytoscape, KaTeX and DOMPurify;
// Mermaid's own THIRD_PARTY_NOTICES names none of them. The build (scripts/build.ts) writes their
// licence and notice files beside it, read from node_modules: the packages Mermaid depends on, and
// theirs in turn, without type declarations (@types/), which no browser build holds. Each text
// appears once, with every package it belongs to and where that package's source is.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

/** Where the package carries the licences, beside the bundle. */
export const MERMAID_LICENCES = "dist/vendor/mermaid/THIRD_PARTY_LICENSES.txt";

/** A file of a package's top level, or of a folder there, that holds its licence or notice. */
const LICENCE_FILE = /^(licen[cs]es?|notice|copying)/i;

interface Package {
  name: string;
  version: string;
  licence: string;
  source: string;
  dir: string;
}

/** The folder of `name` as Node.js resolves it from `from`: its node_modules, then its parents'. */
function resolveFrom(name: string, from: string): string {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return candidate;
    if (dirname(dir) === dir) throw new Error(`${name}, a dependency of ${from}, is not installed`);
  }
}

/** The address of a package's source, from its repository field, as a browser opens it. */
function sourceOf(name: string, repository: unknown): string {
  const raw =
    typeof repository === "string"
      ? repository
      : typeof repository === "object" && repository !== null && "url" in repository
        ? String(repository.url)
        : "";
  const github = /^(?:github:)?([\w.-]+\/[\w.-]+)$/.exec(raw);
  if (github) return `https://github.com/${github[1]}`;
  const url = raw
    .replace(/^git\+/, "")
    .replace(/^git:\/\//, "https://")
    .replace(/^ssh:\/\/git@/, "https://")
    .replace(/^git@([^:]+):/, "https://$1/")
    .replace(/\.git$/, "");
  return url.startsWith("https://") ? url : `https://www.npmjs.com/package/${name}`;
}

/** Mermaid's dependencies and theirs, each name and version once, in the order found. */
function dependenciesOf(mermaid: string): Package[] {
  const found = new Map<string, Package>();
  const visit = (dir: string, root: boolean) => {
    const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
      name: string;
      version: string;
      license?: unknown;
      repository?: unknown;
      dependencies?: Record<string, string>;
    };
    const key = `${manifest.name}@${manifest.version}`;
    if (found.has(key)) return;
    if (!root) {
      found.set(key, {
        name: manifest.name,
        version: manifest.version,
        licence:
          typeof manifest.license === "string" ? manifest.license : "named in its licence file",
        source: sourceOf(manifest.name, manifest.repository),
        dir,
      });
    }
    for (const name of Object.keys(manifest.dependencies ?? {})) {
      if (!name.startsWith("@types/")) visit(resolveFrom(name, dir), false);
    }
  };
  visit(mermaid, true);
  return [...found.values()];
}

/** The licence and notice files of a package, as paths relative to its folder, sorted. */
function licenceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)
    .filter((name) => LICENCE_FILE.test(name))
    .sort()) {
    if (statSync(join(dir, entry)).isDirectory()) {
      files.push(
        ...readdirSync(join(dir, entry))
          .sort()
          .map((file) => join(entry, file)),
      );
    } else files.push(entry);
  }
  return files;
}

/**
 * The text of MERMAID_LICENCES for the Mermaid installed in `nodeModules`. A dependency without a
 * licence file stops the build: the package would carry its code without its licence.
 */
export function mermaidLicences(nodeModules: string): string {
  const mermaid = join(nodeModules, "mermaid");
  const { version } = JSON.parse(readFileSync(join(mermaid, "package.json"), "utf8")) as {
    version: string;
  };
  const texts = new Map<string, Package[]>();
  for (const dependency of dependenciesOf(mermaid)) {
    const files = licenceFiles(dependency.dir);
    if (files.length === 0) throw new Error(`${dependency.name} has no licence file to carry`);
    for (const file of files) {
      const text = `--- ${file} ---\n\n${readFileSync(join(dependency.dir, file), "utf8").trim()}`;
      texts.set(text, [...(texts.get(text) ?? []), dependency]);
    }
  }
  const intro = [
    "Licences of the packages in Mermaid's browser build",
    "",
    `mermaid.min.js beside this file is the browser build of Mermaid ${version}. Mermaid bundles`,
    "code of the packages it depends on into it. These are those packages, as installed with",
    `Mermaid ${version} for this release; the build may hold another version of the same range.`,
    "Mermaid's own licence and notices are LICENSE and THIRD_PARTY_NOTICES beside this file.",
    "Each package below names its licence and the address of its source.",
  ];
  const parts = [...intro, ""];
  for (const [text, packages] of texts) {
    parts.push("=".repeat(78));
    for (const p of packages)
      parts.push(`${p.name} ${p.version}, ${p.licence}, source: ${p.source}`);
    parts.push("=".repeat(78), "", text, "");
  }
  return parts.join("\n");
}
