// The licences of the packages inside Mermaid's browser build. dist/vendor/mermaid/mermaid.min.js is
// one file that holds code of other packages, such as elkjs, cytoscape, KaTeX and DOMPurify;
// Mermaid's own THIRD_PARTY_NOTICES names none of them. The build (scripts/build.ts) writes their
// licences beside it.
//
// Which packages, in which versions: scripts/mermaid-packages.ts.
//
// Some builds inside the bundle hold code of yet other libraries, which no map names: DOMPurify's
// and cytoscape's. esbuild keeps their licence comments at the end of mermaid.min.js. The file
// carries those comments, and mermaid-licences/inlined.txt the licence texts they refer to; a
// change of the comments stops the build until both are read again.
//
// The licence texts: from the installed copy of each package, of the same version where npm
// installed one, else of the same release line, which the entry says; for a package npm does not
// install, from mermaid-licences/ beside this file. Each text appears once, with every package it
// belongs to and where its source is.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  bundledPackages,
  readJson,
  readStored,
  STORED_LICENCES,
  type Bundled,
} from "./mermaid-packages.ts";

/** Where the package carries the licences, beside the bundle. */
export const MERMAID_LICENCES = "dist/vendor/mermaid/THIRD_PARTY_LICENSES.txt";

/** Where the errors below send a maintainer: the header says where each text comes from. */
const HEADER = "(scripts/mermaid-licences.ts, header)";

/** A licence or notice file of a package's top level, or a folder there that holds them. */
const LICENCE_FILE = /^(licen[cs]es?|notice|copying|thirdpartynotices)(-[a-z]+)?(\.(md|txt))?$/i;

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
interface Entry extends Bundled {
  licence: string;
  line: string;
  statement?: string;
  text: string;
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
  const used = chosen ? `, used under ${chosen.licence}` : "";
  const line = `${p.name} ${p.version}, ${licence || "licence: see its text below"}${used}${note}, source: ${source}`;
  const statement = chosen?.statement?.(p);
  return { ...p, licence, line, ...(statement && { statement }) };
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
  // khroma's manifest names no licence, its licence file does
  const licence = copy.licence || (text.includes("The MIT License (MIT)") ? "MIT" : "");
  return { ...describe(p, licence, copy.source, note), text };
}

/**
 * The entry from a stored text. A text stored for another version stops the build, so a new Mermaid
 * gets its texts read again.
 */
function fromStored(p: Bundled): Entry | undefined {
  const stored = readStored(p.name);
  if (!stored) return undefined;
  const version = stored.field("Version");
  if (version !== p.version)
    throw new Error(
      `the licence text of ${p.name} is stored for ${version}, the build holds ${p.version}: read ` +
        `its licence at ${p.version} from its repository and update its file and Version line ${HEADER}.`,
    );
  return { ...describe(p, stored.field("Licence"), stored.field("Source"), ""), text: stored.text };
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
 * The entry of each package in the Mermaid installed in `nodeModules`. A package without a licence
 * text stops the build: the package would carry its code without its licence.
 */
export function mermaidEntries(nodeModules: string): Entry[] {
  const copies = installedCopies(nodeModules);
  return bundledPackages(nodeModules).map((p) => {
    const entry = fromInstalled(p, copies.get(p.name) ?? []) ?? fromStored(p);
    if (!entry)
      throw new Error(
        `Mermaid's build holds ${p.name} ${p.version}, and no copy of that release line is ` +
          `installed: store its licence text in scripts/mermaid-licences/ ${HEADER}.`,
      );
    return entry;
  });
}

/**
 * The text of MERMAID_LICENCES for the Mermaid installed in `nodeModules`.
 */
export function mermaidLicences(nodeModules: string): string {
  const { version } = readJson(join(nodeModules, "mermaid/package.json")) as Bundled;
  const texts = new Map<string, Entry[]>();
  for (const entry of mermaidEntries(nodeModules))
    texts.set(entry.text, [...(texts.get(entry.text) ?? []), entry]);
  const parts = [
    "Licences of the packages in Mermaid's browser build",
    "",
    `mermaid.min.js beside this file is the browser build of Mermaid ${version}. It holds code of`,
    "the packages below and of the libraries named in the licence comments at the end. Mermaid's own",
    "licence and notices are LICENSE and THIRD_PARTY_NOTICES beside this file. Each package below",
    "names its licence and the address of its source; where it offers a choice, the licence Pagestone",
    "uses. Where an entry names another version for its licence text, the text comes from that version",
    "of the same release line. The versions of the packages inside Mermaid's parser are those of the",
    "installed parser release that Mermaid requires, whose chunks match those the build names. The",
    "build of roughjs names no version of its dependencies: theirs are those npm installs for the",
    "ranges roughjs names.",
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
