// The licences the package carries beside Mermaid's browser build (scripts/mermaid-licences.ts):
// one entry for each package its source maps name, in the version they name.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { CARRIED } from "../../scripts/build.ts";
import { MERMAID_LICENCES, mermaidLicences } from "../../scripts/mermaid-licences.ts";
import { bundledManifests } from "../../scripts/mermaid-manifests.ts";
import { bundledPackages } from "../../scripts/mermaid-packages.ts";

const nodeModules = fileURLToPath(new URL("../../node_modules/", import.meta.url));

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

test("the package carries a licence for each package inside Mermaid's build, in its version", () => {
  assert.ok(CARRIED.includes(MERMAID_LICENCES));
  const bundled = bundledPackages(nodeModules);
  const text = mermaidLicences(nodeModules);
  for (const p of bundled) {
    assert.match(p.version, /^\d/, p.name);
    assert.match(text, new RegExp(`^${escape(`${p.name} ${p.version}`)}, `, "m"), p.name);
  }
  // every package and version the map names by its pnpm path, read here apart from the writer
  const map = (
    JSON.parse(readFileSync(join(nodeModules, "mermaid/dist/mermaid.min.js.map"), "utf8")) as {
      sources: string[];
    }
  ).sources.join("\n");
  const named = new Set(
    [...map.matchAll(/\.pnpm\/[^/]+\/node_modules\/((?:@[^/]+\/)?[^/]+)\//g)].map((m) => m[0]),
  );
  assert.ok(named.size > 50, `${String(named.size)} packages`);
  for (const path of named) {
    const [, store = "", name = ""] = /\.pnpm\/([^/]+)\/node_modules\/(.+)\/$/.exec(path) ?? [];
    const version = store.slice(name.length + 1).split("_")[0] ?? "";
    assert.match(text, new RegExp(`^${escape(`${name} ${version}`)}, `, "m"), path);
  }
  // a scoped package, and a package the build holds in two versions
  assert.match(text, /^@braintree\/sanitize-url \d/m);
  assert.match(text, /^d3-array 2\./m);
  assert.match(text, /^d3-array 3\./m);
  const elkjs = /\.pnpm\/elkjs@([^/_]+)\//.exec(map)?.[1] ?? "";
  // elkjs, used under the Eclipse Public License, which asks where its source is
  assert.match(
    text,
    new RegExp(
      `^elkjs ${escape(elkjs)}, EPL-2\\.0 OR GPL-3\\.0-or-later, used under EPL-2\\.0\\b`,
      "m",
    ),
  );
  assert.ok(
    text.includes(`under EPL-2.0 at https://github.com/eclipse-elk/elk (tag v${elkjs})`),
    "where elkjs's Java source is",
  );
  assert.match(text, /Eclipse Public License - v 2\.0/);
  assert.match(text, /^dompurify \S+, \(MPL-2\.0 OR Apache-2\.0\), used under Apache-2\.0\b/m);
  // the code DOMPurify's and cytoscape's builds hold, with its licence comments and text
  assert.match(
    text,
    /Ralf S\. Engelschall[\s\S]*Gaetan Renaudeau[\s\S]*Permission is hereby granted/,
  );
  // licence files only: no script whose name starts with "license"
  assert.doesNotMatch(text, /^--- \S+\.m?js ---$/m);
});

test("the list holds the packages only Mermaid's build holds, and those roughjs's build hides", () => {
  const names = bundledPackages(nodeModules).map((p) => p.name);
  // no dependency walk of node_modules finds these
  const onlyBuilt = ["js-yaml", "fastdom", "langium", "vscode-uri", "path-browserify"];
  // and no map names these
  const inRough = ["hachure-fill", "path-data-parser", "points-on-curve", "points-on-path"];
  for (const name of [...onlyBuilt, ...inRough]) assert.ok(names.includes(name), name);
});

/** A node_modules with a Mermaid whose map names `sources`, and the packages in `files`. */
function fixture(t: TestContext, sources: string[], files: Record<string, string>): string {
  const temp = mkdtempSync(join(tmpdir(), "pagestone-licences-"));
  t.after(() => {
    rmSync(temp, { recursive: true, force: true });
  });
  const dir = join(temp, "node_modules");
  const write = (path: string, text: string) => {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  write("mermaid/package.json", JSON.stringify({ name: "mermaid", version: "1.0.0" }));
  write(
    "mermaid/dist/mermaid.min.js.map",
    JSON.stringify({ sources: ["../src/a.ts", ...sources] }),
  );
  write("mermaid/dist/mermaid.min.js", `code\n${comments}`);
  for (const [path, text] of Object.entries(files)) write(path, text);
  return dir;
}

/** The licence comments the bundle must end with, as stored. */
const comments = readFileSync(
  new URL("../../scripts/mermaid-licences/bundled-license-information.txt", import.meta.url),
  "utf8",
);

const store = (name: string, version: string, peers = "") =>
  `../../../node_modules/.pnpm/${name.replace("/", "+")}@${version}${peers}/node_modules/${name}/index.js`;
const manifest = (name: string, version: string, license: string) =>
  JSON.stringify({ name, version, license });

test("a source in no known package stops the build", (t) => {
  const dir = fixture(t, ["../../elsewhere/x.js"], {});
  assert.throws(() => mermaidLicences(dir), /names \.\.\/\.\.\/elsewhere\/x\.js/);
});

test("the licence text comes from the copy of the bundled version, nested or not", (t) => {
  const dir = fixture(t, [store("a", "1.0.0")], {
    "a/package.json": manifest("a", "2.0.0", "ISC"),
    "a/LICENSE": "ISC text",
    "b/package.json": manifest("b", "1.0.0", "MIT"),
    "b/node_modules/a/package.json": manifest("a", "1.0.0", "BSD-3-Clause"),
    "b/node_modules/a/LICENSE": "BSD text",
  });
  const text = mermaidLicences(dir);
  assert.match(text, /^a 1\.0\.0, BSD-3-Clause, source: https:\/\/www\.npmjs\.com\/package\/a$/m);
  assert.match(text, /BSD text/);
  assert.doesNotMatch(text, /ISC text/);
});

test("a copy of another major version gives no licence text", (t) => {
  const dir = fixture(t, [store("a", "1.0.0")], {
    "a/package.json": manifest("a", "2.0.0", "ISC"),
    "a/LICENSE": "ISC text",
  });
  assert.throws(() => mermaidLicences(dir), /holds a 1\.0\.0, and no copy of that release line/);
});

test("a copy of the same major version gives its text, and says so", (t) => {
  const dir = fixture(t, [store("a", "1.0.0"), store("c", "1.0.0")], {
    "a/package.json": manifest("a", "1.2.0", "MIT"),
    "a/LICENSE": "MIT text",
    "c/package.json": manifest("c", "1.0.0", "MIT"),
    "c/LICENSE": "MIT text",
  });
  const text = mermaidLicences(dir);
  assert.match(text, /^a 1\.0\.0, MIT \(licence text of 1\.2\.0\), source: /m);
  assert.equal(text.split("MIT text").length, 2);
});

test("an installed package without a licence file stops the build", (t) => {
  const dir = fixture(t, [store("a", "1.0.0")], {
    "a/package.json": manifest("a", "1.0.0", "MIT"),
  });
  assert.throws(() => mermaidLicences(dir), /a 1\.0\.0 has no licence file/);
});

test("a stored licence text of another version stops the build", (t) => {
  const dir = fixture(t, [store("js-yaml", "9.9.9")], {});
  assert.throws(() => mermaidLicences(dir), /js-yaml is stored for \S+, the build holds 9\.9\.9/);
});

test("a scoped package and two versions of one package each get their entry", (t) => {
  const dir = fixture(
    t,
    [store("@s/a", "1.0.0", "_peer@2.0.0"), store("b", "1.0.0"), store("b", "2.0.0")],
    {},
  );
  assert.deepEqual(bundledPackages(dir), [
    { name: "@s/a", version: "1.0.0" },
    { name: "b", version: "1.0.0" },
    { name: "b", version: "2.0.0" },
  ]);
});

test("a package without a version stops the build", (t) => {
  const dir = fixture(t, ["../../../node_modules/a/index.js"], {});
  assert.throws(() => bundledPackages(dir), /names no version of a:/);
});

test("other sources of vscode-uri than those its licence text was read for stop the build", (t) => {
  const chunk = "@mermaid-js/parser/dist/chunks/mermaid-parser.core/info-AAAAAAAA.mjs";
  const dir = fixture(t, ["../../parser/dist/chunks/mermaid-parser.core/info-BBBBBBBB.mjs"], {
    "@mermaid-js/parser/package.json": manifest("@mermaid-js/parser", "1.0.0", "MIT"),
    [chunk]: "",
    [`${chunk}.map`]: JSON.stringify({
      sources: ["webpack://LIB/webpack/bootstrap", "webpack://LIB/src/uri.ts"],
      sourcesContent: ["", "changed"],
    }),
  });
  assert.throws(() => bundledPackages(dir), /holds sources of vscode-uri with the SHA-256/);
});

test("roughjs brings the packages its build holds, in the versions installed with it", (t) => {
  const rough = { name: "roughjs", version: "1.0.0", dependencies: { a: "^0.1.0" } };
  const files = {
    "roughjs/package.json": JSON.stringify(rough),
    "a/package.json": manifest("a", "0.1.3", "MIT"),
  };
  assert.deepEqual(bundledPackages(fixture(t, [store("roughjs", "1.0.0")], files)), [
    { name: "a", version: "0.1.3" },
    { name: "roughjs", version: "1.0.0" },
  ]);
  const other = fixture(t, [store("roughjs", "1.0.1")], files);
  assert.throws(() => bundledPackages(other), /holds roughjs 1\.0\.1, installed is 1\.0\.0/);
});

test("the package carries a manifest of every package inside Mermaid's build, each version apart", () => {
  const manifests = bundledManifests(nodeModules);
  assert.deepEqual(
    [...manifests.values()].map((m) => {
      const { name, version, license } = m as { name: string; version: string; license: string };
      assert.ok(license, `${name} names its licence`);
      return { name, version };
    }),
    bundledPackages(nodeModules),
  );
  for (const path of manifests.keys()) assert.ok(CARRIED.includes(path), path);
});

test("a copy nested below roughjs is the one its build holds", (t) => {
  const rough = { name: "roughjs", version: "1.0.0", dependencies: { a: "^0.1.0" } };
  const dir = fixture(t, [store("roughjs", "1.0.0")], {
    "roughjs/package.json": JSON.stringify(rough),
    "roughjs/node_modules/a/package.json": manifest("a", "0.1.3", "MIT"),
    "a/package.json": manifest("a", "2.0.0", "MIT"),
  });
  assert.deepEqual(bundledPackages(dir)[0], { name: "a", version: "0.1.3" });
});

test("a package only the build holds takes its stored licence text", (t) => {
  const dir = fixture(t, [store("fastdom", "1.0.12")], {});
  assert.match(
    mermaidLicences(dir),
    /^fastdom 1\.0\.12, MIT, source: https:\/\/github\.com\/wilsonpage\/fastdom$/m,
  );
});

test("changed licence comments at the end of the bundle stop the build", (t) => {
  const dir = fixture(t, [], {});
  writeFileSync(
    join(dir, "mermaid/dist/mermaid.min.js"),
    `${comments}\n/*! more */`.replace("Koen Bok", "K. B."),
  );
  assert.throws(
    () => mermaidLicences(dir),
    /licence comments at the end of mermaid\.min\.js differ/,
  );
});
