// The licences of the packages inside Mermaid's browser build. dist/vendor/mermaid/mermaid.min.js is
// one file that holds the code of the packages Mermaid depends on. The build (scripts/build.ts)
// writes their licences beside it, with the notices of those that hold code of other projects, such
// as d3's in Mermaid's Sankey diagram.
//
// Which packages these are says scripts/bundled-packages.ts. The file starts with a comment, the notices of
// Mermaid and these packages. A build tool usually keeps the licence comments of other code in its
// output: a second one stops the build, since no list here would name that code. Code taken over
// without such a comment is listed only as far as Mermaid's notices name it: read them again with
// each update.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Bundled, bundledPackages } from "./bundled-packages.ts";

/** Where the package carries the licences, beside the bundle. */
export const MERMAID_LICENCES = "dist/vendor/mermaid/THIRD_PARTY_LICENSES.txt";

/** A licence or notice file at a package's top level. */
const LICENCE_FILE = /^(licen[cs]es?|notice|copying|third_party_notices)(\.(md|txt))?$/i;

/** The licence and notice texts of a package. One without any stops the build. */
function licenceText({ name, version, dir }: Bundled): string {
  const files = readdirSync(dir)
    .filter((file) => LICENCE_FILE.test(file))
    .sort();
  if (files.length === 0) throw new Error(`${name} ${version} has no licence file.`);
  return files.map((file) => readFileSync(join(dir, file), "utf8").trim()).join("\n\n");
}

/** The text of MERMAID_LICENCES for the Mermaid installed in `nodeModules`. */
export function mermaidLicences(nodeModules: string): string {
  const mermaid = join(nodeModules, "mermaid");
  const bundle = readFileSync(join(mermaid, "dist/mermaid.min.js"), "utf8");
  const own = bundle.startsWith("/*!") ? bundle.indexOf("*/") : 0;
  if (/\/\*!|@license|@preserve/.test(bundle.slice(own))) {
    throw new Error(
      "mermaid.min.js holds a licence comment besides its first one: name the code it belongs " +
        "to, with its licence (scripts/mermaid-licences.ts, header).",
    );
  }
  const { version } = JSON.parse(readFileSync(join(mermaid, "package.json"), "utf8")) as Bundled;
  // each text once, with every package it belongs to
  const texts = new Map<string, string[]>();
  for (const bundled of bundledPackages(nodeModules, "mermaid")) {
    const text = licenceText(bundled);
    const line = `${bundled.name} ${bundled.version}, ${bundled.licence}`;
    texts.set(text, [...(texts.get(text) ?? []), line]);
  }
  const rule = "=".repeat(78);
  return [
    "Licences of the packages in Mermaid's browser build",
    "",
    `mermaid.min.js beside this file is the browser build of Mermaid ${version}. It holds the code of`,
    "the packages below. Mermaid's own licence and notices are LICENSE and THIRD_PARTY_NOTICES",
    "beside this file.",
    "",
    ...[...texts].flatMap(([text, lines]) => [rule, ...lines, rule, "", text, ""]),
  ].join("\n");
}
