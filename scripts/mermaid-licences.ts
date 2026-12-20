// The licences of the packages inside Mermaid's browser build. dist/vendor/mermaid/mermaid.min.js is
// one file that holds code of other packages, such as elkjs, cytoscape, KaTeX and DOMPurify;
// Mermaid's own THIRD_PARTY_NOTICES names none of them. The build (scripts/build.ts) writes their
// licences beside it.
//
// Which packages, in which versions: the source map of that file (mermaid.min.js.map) names every
// source it was built from by its path in Mermaid's pnpm store, such as
// node_modules/.pnpm/elkjs@0.12.0/node_modules/elkjs/... For the part that comes from Mermaid's
// parser it names only the parser's chunks, by names whose hashes differ from those the installed
// parser ships, which is the release Mermaid requires: the source maps of the installed parser's
// chunks name what they hold, once their kinds (info, pie, ...) are the same. A source of any other
// kind stops the build, so a new Mermaid cannot bring a package this file leaves out.
//
// Some builds inside the bundle hold code of yet other libraries, which no map names: DOMPurify's
// and cytoscape's. esbuild keeps their licence comments at the end of mermaid.min.js. The file
// carries those comments, and mermaid-licences/inlined.txt the licence texts they refer to; a
// change of the comments stops the build until both are read again.
//
// The licence texts: from the installed copy of each package, of the same version where npm
// installed one, else of the same release line, which the entry says. Some packages npm does not
// install with Mermaid, because only its build holds them; their texts are in mermaid-licences/
// beside this file, one per package, read from their repositories at that version: "Package:",
// "Version:", "Licence:" and "Source:" lines, a blank line, then the text. Each text appears once,
// with every package it belongs to and where its source is.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Where the package carries the licences, beside the bundle. */
export const MERMAID_LICENCES = "dist/vendor/mermaid/THIRD_PARTY_LICENSES.txt";

/** The licence texts of bundled packages npm does not install: <name, "/" as "+">.txt. */
const STORED_LICENCES = new URL("./mermaid-licences/", import.meta.url);

/** A licence or notice file of a package's top level, or a folder there that holds them. */
const LICENCE_FILE = /^(licen[cs]es?|notice|copying|thirdpartynotices)(-[a-z]+)?(\.(md|txt))?$/i;

/** A package the bundle holds code of, with the version its source map names, or "". */
export interface Bundled {
  name: string;
  version: string;
}

/**
 * The licence Pagestone takes where a package offers a choice, and what that licence asks for.
 * EPL-2.0 asks whoever passes the code on in compiled form to say where its source is (3.1 a).
 */
const CHOSEN: Partial<Record<string, { licence: string; statement?: (p: Bundled) => string }>> = {
  // elkjs is ELK's Java code compiled to JavaScript with GWT: its source is ELK's
  elkjs: {
    licence: "EPL-2.0",
    statement: (p) =>
      `elkjs ${p.version} is compiled from the Java source of the Eclipse Layout Kernel, available ` +
      `under EPL-2.0 at https://github.com/eclipse-elk/elk (tag v${p.version}); the build that ` +
      `compiles it is at https://github.com/kieler/elkjs (tag ${p.version}).`,
  },
  dompurify: { licence: "Apache-2.0" },
};

interface Installed {
  version: string;
  dir: string;
  licence: string;
  source: string;
}

/** What the file lists for one package: its line, a statement its licence asks for, its text. */
interface Entry {
  line: string;
  statement?: string;
  text: string;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** The address of a package's source, from its repository field, as a browser opens it. */
function sourceOf(name: string, repository: unknown): string {
  const raw =
    typeof repository === "string"
      ? repository
      : typeof repository === "object" && repository !== null && "url" in repository
        ? String(repository.url)
        : "";
  const github = /^(?:github:)?([\w.-]+\/[\w.-]+)$/.exec(raw)?.[1];
  if (github) return `https://github.com/${github}`;
  const url = raw
    .replace(/^git\+/, "")
    .replace(/^git:\/\//, "https://")
    .replace(/^ssh:\/\/git@/, "https://")
    .replace(/^git@([^:]+):/, "https://$1/")
    .replace(/\.git$/, "");
  return url.startsWith("https://") ? url : `https://www.npmjs.com/package/${name}`;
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

function sourcesOf(map: string): string[] {
  return (readJson(map) as { sources: string[] }).sources;
}

/** Where the errors below send a maintainer: the header says how the list is made. */
const HEADER = "(scripts/mermaid-licences.ts, header)";

function unknownSource(map: string, source: string): Error {
  return new Error(
    `${map} names ${source}, which lies in no package. Teach bundledPackages() which package ` +
      `this kind of path belongs to, and give that package a licence text ${HEADER}.`,
  );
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
    for (const source of sourcesOf(join(chunks, file))) {
      const p = packageOf(source);
      if (p) add(p);
      // vscode-uri ships as a webpack build named LIB, whose map names its own sources
      else if (source.startsWith("webpack://LIB/src/")) add({ name: "vscode-uri", version: "" });
      else if (!/^(\.\.\/\.\.\/\.\.\/src\/|webpack:\/\/LIB\/webpack\/)/.test(source))
        throw unknownSource(join(chunks, file), source);
    }
  }
}

/**
 * The packages Mermaid's browser build in `nodeModules` holds code of, sorted by name. Throws on a
 * source that is neither in node_modules nor Mermaid's or its parser's own.
 */
export function bundledPackages(nodeModules: string): Bundled[] {
  // by name and version: the build may hold two versions of one package, such as d3-shape 1 and 3
  const found = new Map<string, Bundled>();
  const add = (p: Bundled) => {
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
  return [...found.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
}

/** Every installed copy of each package in `nodeModules`, nested node_modules included. */
function installedCopies(nodeModules: string): Map<string, Installed[]> {
  const copies = new Map<string, Installed[]>();
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir).filter((e) => !e.startsWith("."))) {
      const names = entry.startsWith("@")
        ? readdirSync(join(dir, entry)).map((n) => `${entry}/${n}`)
        : [entry];
      for (const name of names) {
        const pkg = join(dir, name);
        if (!existsSync(join(pkg, "package.json"))) continue;
        const manifest = readJson(join(pkg, "package.json")) as {
          version: string;
          license?: unknown;
          repository?: unknown;
        };
        const copy = {
          version: manifest.version,
          dir: pkg,
          licence: typeof manifest.license === "string" ? manifest.license : "",
          source: sourceOf(name, manifest.repository),
        };
        copies.set(name, [...(copies.get(name) ?? []), copy]);
        if (existsSync(join(pkg, "node_modules"))) visit(join(pkg, "node_modules"));
      }
    }
  };
  visit(nodeModules);
  return copies;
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

/** The line of a package, and the statement its chosen licence asks for. */
function describe(p: Bundled, licence: string, source: string, note: string): Omit<Entry, "text"> {
  const chosen = CHOSEN[p.name];
  const version = p.version || "(version not named in the build)";
  const used = chosen ? `, used under ${chosen.licence}` : "";
  const line = `${p.name} ${version}, ${licence || "licence: see its text below"}${used}${note}, source: ${source}`;
  const statement = chosen?.statement?.(p);
  return statement ? { line, statement } : { line };
}

/** The release line of a version: its major, or major and minor below 1.0. */
function releaseLine(version: string): string {
  const [major = "", minor = ""] = version.split(".");
  return major === "0" ? `0.${minor}` : major;
}

/**
 * The entry of a package from its installed copy: of the same version, or else of the same release
 * line, whose licence is the same in practice. Another major version may carry another licence.
 */
function fromInstalled(p: Bundled, copies: Installed[]): Entry | undefined {
  const copy =
    copies.find((c) => c.version === p.version) ??
    copies.find((c) => releaseLine(c.version) === releaseLine(p.version));
  if (!copy) return undefined;
  const files = licenceFiles(copy.dir);
  if (files.length === 0)
    throw new Error(
      `${p.name} ${copy.version} has no licence file: store its text in ` +
        `scripts/mermaid-licences/ ${HEADER}.`,
    );
  const text = files
    .map((file) => `--- ${file} ---\n\n${readFileSync(join(copy.dir, file), "utf8").trim()}`)
    .join("\n\n");
  const note = copy.version === p.version ? "" : ` (licence text of ${copy.version})`;
  return { ...describe(p, copy.licence, copy.source, note), text };
}

/**
 * The entry from a stored text: "Key: value" lines (Package, Version, Licence, Source), a blank
 * line, then the licence text. A text stored for another version stops the build, so a new Mermaid
 * gets its texts read again.
 */
function fromStored(p: Bundled): Entry | undefined {
  const file = new URL(`${p.name.replace("/", "+")}.txt`, STORED_LICENCES);
  if (!existsSync(file)) return undefined;
  const [head = "", ...rest] = readFileSync(file, "utf8").split("\n\n");
  const field = (key: string) => new RegExp(`^${key}: (.+)$`, "m").exec(head)?.[1] ?? "";
  const stored = field("Version");
  if (p.version && stored !== p.version)
    throw new Error(
      `the licence text of ${p.name} is stored for ${stored}, the build holds ${p.version}: read ` +
        `its licence at ${p.version} from its repository and update its file and Version line ${HEADER}.`,
    );
  const note = p.version ? "" : ` (licence text of ${stored})`;
  return {
    ...describe(p, field("Licence"), field("Source"), note),
    text: rest.join("\n\n").trim(),
  };
}

/** The licence comments at the end of mermaid.min.js, as stored when their texts were read. */
function keptComments(nodeModules: string): string {
  const bundle = readFileSync(join(nodeModules, "mermaid/dist/mermaid.min.js"), "utf8");
  const start = bundle.lastIndexOf("/*! Bundled license information:");
  const kept = start < 0 ? "" : bundle.slice(start, bundle.indexOf("*/", start) + 2);
  const stored = readFileSync(new URL("bundled-license-information.txt", STORED_LICENCES), "utf8");
  if (kept.trim() !== stored.trim())
    throw new Error(
      `The licence comments at the end of mermaid.min.js differ from ` +
        `scripts/mermaid-licences/bundled-license-information.txt: copy the block from the end of ` +
        `mermaid.min.js into it, and give every library it names its notice and licence in ` +
        `inlined.txt there ${HEADER}.`,
    );
  return kept;
}

/**
 * The text of MERMAID_LICENCES for the Mermaid installed in `nodeModules`. A package without a
 * licence text stops the build: the package would carry its code without its licence.
 */
export function mermaidLicences(nodeModules: string): string {
  const { version } = readJson(join(nodeModules, "mermaid/package.json")) as Bundled;
  const copies = installedCopies(nodeModules);
  const texts = new Map<string, Entry[]>();
  for (const p of bundledPackages(nodeModules)) {
    const entry = fromInstalled(p, copies.get(p.name) ?? []) ?? fromStored(p);
    if (!entry)
      throw new Error(
        `Mermaid's build holds ${p.name} ${p.version}, and no copy of that release line is ` +
          `installed: store its licence text in scripts/mermaid-licences/ ${HEADER}.`,
      );
    texts.set(entry.text, [...(texts.get(entry.text) ?? []), entry]);
  }
  const parts = [
    "Licences of the packages in Mermaid's browser build",
    "",
    `mermaid.min.js beside this file is the browser build of Mermaid ${version}. It holds code of`,
    "the packages below, in the versions its source map names, and of the libraries named in the",
    "licence comments at the end. Mermaid's own licence and notices are LICENSE and",
    "THIRD_PARTY_NOTICES beside this file. Each package below names its licence and the address of",
    "its source; where it offers a choice, the licence Pagestone uses. Where an entry names another",
    "version for its licence text, the text comes from that version of the same release line. The",
    "versions of the packages inside Mermaid's parser are those of the installed parser release that",
    "Mermaid requires, whose chunks match those the build names.",
    "",
  ];
  for (const [text, entries] of texts) {
    parts.push("=".repeat(78), ...entries.map((e) => e.line), "=".repeat(78), "");
    for (const entry of entries) if (entry.statement) parts.push(entry.statement, "");
    parts.push(text, "");
  }
  const inlined = readFileSync(new URL("inlined.txt", STORED_LICENCES), "utf8").split("\n\n");
  parts.push("=".repeat(78), "The licence comments at the end of mermaid.min.js", "=".repeat(78));
  parts.push("", keptComments(nodeModules), "", inlined.slice(1).join("\n\n").trim(), "");
  return parts.join("\n");
}
