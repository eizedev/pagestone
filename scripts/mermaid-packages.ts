// The packages inside Mermaid's browser build, mermaid.min.js, with their versions: the licences
// (mermaid-licences.ts) and the manifests (mermaid-manifests.ts) the build writes beside it list them.
//
// The source map of that file (mermaid.min.js.map) names every source it was built from by its path
// in Mermaid's pnpm store, such as node_modules/.pnpm/elkjs@0.12.0/node_modules/elkjs/... For the
// part that comes from Mermaid's parser it names only the parser's chunks, by names whose hashes
// differ from those the installed parser ships, which is the release Mermaid requires: the source
// maps of the installed parser's chunks name what they hold, once their kinds (info, pie, ...) are
// the same. A source of any other kind stops the build, so a new Mermaid cannot bring a package
// this file leaves out.
//
// Two kinds of build inside the bundle hide the packages they hold. vscode-uri's names its sources
// without a version: the stored licence text carries the SHA-256 of the sources it was read for, and
// other sources stop the build. roughjs's names none of its dependencies: they are read from its
// manifest, in the versions npm installed for the ranges it names.
//
// The stored licence texts, in mermaid-licences/, are of packages npm does not install with
// Mermaid, because only its build holds them. They are read from their repositories at that version:
// "Package:", "Version:", "Licence:", "Source:" and, for vscode-uri and path-browserify,
// "Sources-SHA256:" lines, a blank line, then the text.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The licence texts of bundled packages npm does not install: <name, "/" as "+">.txt. */
export const STORED_LICENCES = new URL("./mermaid-licences/", import.meta.url);

/** A package the bundle holds code of, with its version. */
export interface Bundled {
  name: string;
  version: string;
}

export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** A stored text: its "Key: value" lines, a blank line, then the licence text. */
export function readStored(
  name: string,
): { field: (key: string) => string; text: string } | undefined {
  const file = new URL(`${name.replace("/", "+")}.txt`, STORED_LICENCES);
  if (!existsSync(file)) return undefined;
  const [head = "", ...rest] = readFileSync(file, "utf8").split("\n\n");
  return {
    field: (key) => new RegExp(`^${key}: (.+)$`, "m").exec(head)?.[1] ?? "",
    text: rest.join("\n\n").trim(),
  };
}

/** The package a source path of a map lies in, or undefined for a path outside node_modules. */
function packageOf(source: string): Bundled | undefined {
  const at = source.lastIndexOf("node_modules/");
  if (at < 0) return undefined;
  const parts = source.slice(at + "node_modules/".length).split("/");
  const name = parts[0]?.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? "");
  // node_modules/.pnpm/<name, "/" as "+">@<version>[_<peers>]/node_modules/<name>/
  const store = /node_modules\/\.pnpm\/([^/]+)\//.exec(source)?.[1] ?? "";
  const prefix = `${name.replace("/", "+")}@`;
  const version = store.startsWith(prefix) ? (store.slice(prefix.length).split("_")[0] ?? "") : "";
  return { name, version };
}

interface SourceMap {
  sources: string[];
  sourcesContent?: string[];
}

function sourcesOf(map: string): string[] {
  return (readJson(map) as SourceMap).sources;
}

/** Where the errors below send a maintainer: the header says how the list is made. */
const HEADER = "(scripts/mermaid-packages.ts, header)";

function unknownSource(map: string, source: string): Error {
  return new Error(
    `${map} names ${source}, which lies in no package. Teach bundledPackages() which package ` +
      `this kind of path belongs to, and give that package a licence text ${HEADER}.`,
  );
}

/** The packages vscode-uri's webpack build, named LIB, holds in a parser chunk's `map`. */
function uriPackages(map: string, { sources, sourcesContent = [] }: SourceMap): Bundled[] {
  const contents = new Map<string, string>();
  sources.forEach((source, i) => {
    if (!source.startsWith("webpack://LIB/") || source.startsWith("webpack://LIB/webpack/")) return;
    const own = source.startsWith("webpack://LIB/src/") ? "vscode-uri" : undefined;
    const name = packageOf(source)?.name ?? own;
    if (!name) throw unknownSource(map, source);
    contents.set(name, (contents.get(name) ?? "") + (sourcesContent[i] ?? ""));
  });
  return [...contents].map(([name, content]) => {
    const digest = createHash("sha256").update(content).digest("hex");
    const stored = readStored(name);
    if (stored?.field("Sources-SHA256") !== digest)
      throw new Error(
        `${map} holds sources of ${name} with the SHA-256 ${digest}, not those its stored licence ` +
          `text was read for: find the release with these sources, read its licence, and update ` +
          `Version and Sources-SHA256 in its file ${HEADER}.`,
      );
    return { name, version: stored.field("Version") };
  });
}

/** The packages roughjs's build holds: its dependencies, as npm installed them for it. */
function roughPackages(nodeModules: string, version: string): Bundled[] {
  const manifest = (dir: string) =>
    readJson(join(dir, "package.json")) as Bundled & { dependencies?: Record<string, string> };
  const dir = join(nodeModules, "roughjs");
  const rough = manifest(dir);
  if (rough.version !== version)
    throw new Error(
      `Mermaid's build holds roughjs ${version}, installed is ${rough.version}: install the ` +
        `release Mermaid was built with, whose dependencies its build holds ${HEADER}.`,
    );
  return Object.keys(rough.dependencies ?? {}).map((name) => {
    // npm nests a copy below roughjs where another package needs a different version
    const nested = join(dir, "node_modules", name);
    const { version } = manifest(existsSync(nested) ? nested : join(nodeModules, name));
    return { name, version };
  });
}

/** The kinds of parser chunks, each file name without its hash (info-5BNCTR6C.mjs is info). */
function chunkKinds(files: string[]): string {
  const kinds = files.map((f) => (f.split("/").pop() ?? "").replace(/(-[A-Z0-9]{8})?\.mjs$/, ""));
  // every chunk counts, so one chunk more on either side stops the build too
  return kinds
    .filter((k) => k !== "mermaid-parser.core")
    .sort()
    .join(" ");
}

/**
 * The packages the parser's part of the build holds, from the installed parser's chunk maps, once
 * its chunks are of the same kinds as those `bundled` names. The parser's version is the installed
 * one; the map names none.
 */
function parserPackages(nodeModules: string, bundled: string[], add: (p: Bundled) => void): void {
  const dir = join(nodeModules, "@mermaid-js/parser");
  add({
    name: "@mermaid-js/parser",
    version: (readJson(join(dir, "package.json")) as Bundled).version,
  });
  const chunks = join(dir, "dist/chunks/mermaid-parser.core");
  const installed = readdirSync(chunks).filter((f) => f.endsWith(".mjs"));
  if (chunkKinds(installed) !== chunkKinds(bundled))
    throw new Error(
      `Mermaid's build holds parser chunks (${chunkKinds(bundled)}) other than the installed ` +
        `parser's (${chunkKinds(installed)}): install the parser release Mermaid was built with ${HEADER}.`,
    );
  for (const file of readdirSync(chunks)
    .filter((f) => f.endsWith(".map"))
    .sort()) {
    const path = join(chunks, file);
    const map = readJson(path) as SourceMap;
    uriPackages(path, map).forEach(add);
    for (const source of map.sources.filter((name) => !name.startsWith("webpack://LIB/"))) {
      const p = packageOf(source);
      if (p) add(p);
      else if (!source.startsWith("../../../src/")) throw unknownSource(path, source);
    }
  }
}

/**
 * The packages Mermaid's browser build in `nodeModules` holds code of, sorted by name. Throws on a
 * source that is neither in node_modules nor Mermaid's or its parser's own, and on a package without
 * a version.
 */
export function bundledPackages(nodeModules: string): Bundled[] {
  // by name and version: the build may hold two versions of one package, such as d3-shape 1 and 3
  const found = new Map<string, Bundled>();
  const add = (p: Bundled) => {
    if (!p.version)
      throw new Error(`Mermaid's build names no version of ${p.name}: find it out ${HEADER}.`);
    found.set(`${p.name}@${p.version}`, p);
  };
  const map = join(nodeModules, "mermaid/dist/mermaid.min.js.map");
  const parser: string[] = [];
  for (const source of sourcesOf(map)) {
    const p = packageOf(source);
    if (p) add(p);
    else if (source.startsWith("../../parser/dist/")) parser.push(source);
    else if (!source.startsWith("../src/")) throw unknownSource(map, source);
  }
  if (parser.length > 0) parserPackages(nodeModules, parser, add);
  for (const p of [...found.values()])
    if (p.name === "roughjs") roughPackages(nodeModules, p.version).forEach(add);
  return [...found.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
}
