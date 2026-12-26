// The licences the package carries beside Mermaid's browser build (scripts/mermaid-licences.ts):
// one entry for each package the build holds, in its version.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { CARRIED } from "../../scripts/build.ts";
import { bundledPackages } from "../../scripts/bundled-packages.ts";
import { MERMAID_LICENCES, mermaidLicences } from "../../scripts/mermaid-licences.ts";

const nodeModules = fileURLToPath(new URL("../../node_modules/", import.meta.url));

test("the package carries the licence of each package inside Mermaid's build", () => {
  assert.ok(CARRIED.includes(MERMAID_LICENCES));
  const bundled = bundledPackages(nodeModules, "mermaid");
  const text = mermaidLicences(nodeModules);
  const names = bundled.map(({ name }) => name);
  assert.ok(names.includes("@mermaid-js/core") && names.includes("@mermaid-js/diagram-flowchart"));
  for (const { name, version, licence } of bundled) {
    assert.ok(text.includes(`\n${name} ${version}, ${licence}\n`), name);
    // permissive, as CONTRIBUTING.md asks of every dependency
    assert.match(licence, /^(MIT|ISC|Apache-2\.0|BSD-[23]-Clause)$/, name);
  }
  // the notices of a package with code of other projects
  assert.match(text, /@braintree\/sanitize-url[\s\S]*Copyright \(c\) \d+ Braintree/);
  assert.match(text, /d3-sankey[\s\S]*Mike Bostock/);
});

/** A node_modules with a Mermaid that depends on `a`, and the files in `files`. */
function fixture(t: TestContext, files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-licences-"));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const all = {
    "mermaid/package.json": JSON.stringify({ version: "1.0.0", dependencies: { a: "1.0.0" } }),
    "mermaid/dist/mermaid.min.js": "/*!\nnotices\n*/\ncode",
    "a/package.json": JSON.stringify({ version: "1.0.0", license: "MIT" }),
    "a/LICENSE": "text of a",
    ...files,
  };
  for (const [path, text] of Object.entries(all)) {
    if (text === "") continue;
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

test("a package of a package is listed, in the copy nested below it", (t) => {
  const dir = fixture(t, {
    "a/package.json": JSON.stringify({
      version: "1.0.0",
      license: "MIT",
      dependencies: { b: "2.0.0" },
    }),
    "a/node_modules/b/package.json": JSON.stringify({ version: "2.0.0", license: "ISC" }),
    "a/node_modules/b/LICENSE": "text of b",
    "b/package.json": JSON.stringify({ version: "1.0.0", license: "GPL-3.0" }),
  });
  const text = mermaidLicences(dir);
  assert.match(text, /\na 1\.0\.0, MIT\n[^]*text of a\n[^]*\nb 2\.0\.0, ISC\n[^]*text of b\n/);
  assert.doesNotMatch(text, /GPL/);
});

test("a package whose licence or version is not known stops the build", (t) => {
  const manifest = (fields: object) => ({ "a/package.json": JSON.stringify(fields) });
  const cases: [Record<string, string>, RegExp][] = [
    [{ "a/LICENSE": "" }, /a 1\.0\.0 has no licence file/],
    [manifest({ version: "1.0.0" }), /a 1\.0\.0 names no licence/],
    [manifest({ version: "1.0.1", license: "MIT" }), /installed as 1\.0\.1/],
    [
      { "mermaid/dist/mermaid.min.js": "/*!\nnotices\n*/\ncode /*! b, MIT */" },
      /holds a licence comment/,
    ],
  ];
  for (const [files, message] of cases) {
    assert.throws(() => mermaidLicences(fixture(t, files)), message);
  }
});
