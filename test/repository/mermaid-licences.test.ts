// The licences the package carries beside Mermaid's browser build (scripts/mermaid-licences.ts):
// one entry for each package Mermaid depends on, read from the installed node_modules.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { CARRIED } from "../../scripts/build.ts";
import { MERMAID_LICENCES, mermaidLicences } from "../../scripts/mermaid-licences.ts";

const nodeModules = fileURLToPath(new URL("../../node_modules/", import.meta.url));

test("the package carries the licences of the packages inside Mermaid's build", () => {
  assert.ok(CARRIED.includes(MERMAID_LICENCES));
  const text = mermaidLicences(nodeModules);
  const mermaid = JSON.parse(readFileSync(join(nodeModules, "mermaid/package.json"), "utf8")) as {
    dependencies: Record<string, string>;
  };
  for (const name of Object.keys(mermaid.dependencies).filter((n) => !n.startsWith("@types/"))) {
    assert.match(text, new RegExp(`^${name.replaceAll("/", "\\/")} \\S+, `, "m"), name);
  }
  // elkjs, under the Eclipse Public License, with the address of its source
  assert.match(
    text,
    /^elkjs \S+, EPL-2\.0 OR GPL-3\.0-or-later, source: https:\/\/github\.com\/kieler\/elkjs$/m,
  );
  assert.match(text, /Eclipse Public License - v 2\.0/);
  // DOMPurify brings both of its licences
  assert.match(text, /--- LICENSE-MPL ---/);
  // type declarations are in no browser build
  assert.doesNotMatch(text, /^@types\//m);
});

/** A node_modules with a Mermaid that depends on one package, which has `files`. */
function fixture(t: TestContext, files: Record<string, string>): string {
  const temp = mkdtempSync(join(tmpdir(), "pagestone-licences-"));
  t.after(() => {
    rmSync(temp, { recursive: true, force: true });
  });
  const dir = join(temp, "node_modules");
  const write = (path: string, text: string) => {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  write(
    "mermaid/package.json",
    JSON.stringify({ name: "mermaid", version: "1.0.0", dependencies: { a: "^1" } }),
  );
  write("a/package.json", JSON.stringify({ name: "a", version: "1.2.3", license: "MIT" }));
  for (const [path, text] of Object.entries(files)) write(join("a", path), text);
  return dir;
}

test("a package without a licence file stops the build", (t) => {
  assert.throws(() => mermaidLicences(fixture(t, {})), /a has no licence file/);
});

test("each licence text appears once, with its package and the npm address as its source", (t) => {
  const text = mermaidLicences(fixture(t, { LICENSE: "MIT text" }));
  assert.match(text, /^a 1\.2\.3, MIT, source: https:\/\/www\.npmjs\.com\/package\/a$/m);
  assert.equal(text.split("MIT text").length, 2);
});
