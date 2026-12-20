// The licences the package carries beside Mermaid's browser build (scripts/mermaid-licences.ts):
// one entry for each package its source maps name, in the version they name.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { CARRIED } from "../../scripts/build.ts";
import {
  bundledPackages,
  MERMAID_LICENCES,
  mermaidLicences,
} from "../../scripts/mermaid-licences.ts";

const nodeModules = fileURLToPath(new URL("../../node_modules/", import.meta.url));

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

test("the package carries a licence for each package inside Mermaid's build, in its version", () => {
  assert.ok(CARRIED.includes(MERMAID_LICENCES));
  const bundled = bundledPackages(nodeModules);
  const names = bundled.map((p) => p.name);
  // packages only the build holds, which no dependency walk of node_modules finds
  for (const name of ["js-yaml", "fastdom", "langium", "vscode-uri", "path-browserify"]) {
    assert.ok(names.includes(name), name);
  }
  const text = mermaidLicences(nodeModules);
  for (const p of bundled) {
    const version = p.version || "(version not named in the build)";
    assert.match(text, new RegExp(`^${escape(`${p.name} ${version}`)}, `, "m"), p.name);
  }
  // elkjs, used under the Eclipse Public License, which asks where its source is
  assert.match(text, /^elkjs \S+, EPL-2\.0 OR GPL-3\.0-or-later, used under EPL-2\.0\b/m);
  assert.match(
    text,
    /^The source code of elkjs (\S+) is available under EPL-2\.0 at \S+ \(tag \1\)/m,
  );
  assert.match(text, /Eclipse Public License - v 2\.0/);
  assert.match(text, /^dompurify \S+, \(MPL-2\.0 OR Apache-2\.0\), used under Apache-2\.0\b/m);
  // licence files only: no script whose name starts with "license"
  assert.doesNotMatch(text, /^--- \S+\.m?js ---$/m);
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
  for (const [path, text] of Object.entries(files)) write(path, text);
  return dir;
}

const store = (name: string, version: string) =>
  `../../../node_modules/.pnpm/${name}@${version}/node_modules/${name}/index.js`;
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
  assert.throws(() => mermaidLicences(dir), /holds a, whose licence text is unknown/);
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
  assert.throws(() => mermaidLicences(dir), /a has no licence file/);
});

test("a stored licence text of another version stops the build", (t) => {
  const dir = fixture(t, [store("js-yaml", "9.9.9")], {});
  assert.throws(() => mermaidLicences(dir), /js-yaml is stored for \S+, the build holds 9\.9\.9/);
});
