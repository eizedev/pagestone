// The manifests by which scanners find the packages inside the builds of Mermaid and ECharts
// (scripts/bundled-packages.ts).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CARRIED } from "../../scripts/build.ts";
import { bundledManifests, bundledPackages } from "../../scripts/bundled-packages.ts";
import { BUNDLED_LIBRARIES } from "../../src/engine/version.ts";

const nodeModules = fileURLToPath(new URL("../../node_modules/", import.meta.url));

test("the package carries a manifest for each package inside the builds of Mermaid and ECharts", () => {
  const manifests = bundledManifests(nodeModules);
  const named = [...manifests.values()] as { name: string; version: string; license: string }[];
  for (const library of BUNDLED_LIBRARIES) {
    const bundled = bundledPackages(nodeModules, library);
    assert.ok(bundled.length > 0, library);
    for (const { name, version, licence } of bundled) {
      const manifest = named.find((other) => other.name === name && other.version === version);
      assert.equal(manifest?.license, licence, name);
    }
  }
  for (const path of manifests.keys()) {
    assert.ok(CARRIED.includes(path), path);
    // in a node_modules, Node.js would take the folder for the package itself
    assert.doesNotMatch(path, /node_modules/);
  }
});

test("a version that two packages bring is listed once, and another version beside it", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-bundled-"));
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const install = (path: string, version: string, dependencies = {}) => {
    const file = join(dir, path, "package.json");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ version, license: "MIT", dependencies }));
  };
  install("mermaid", "1.0.0", { a: "1.0.0", b: "1.0.0", c: "2.0.0" });
  install("a", "1.0.0", { c: "1.0.0" });
  install("a/node_modules/c", "1.0.0");
  install("b", "1.0.0", { c: "1.0.0" });
  install("b/node_modules/c", "1.0.0");
  install("c", "2.0.0");
  const listed = bundledPackages(dir, "mermaid").map(({ name, version }) => `${name} ${version}`);
  assert.deepEqual(listed.sort(), ["a 1.0.0", "b 1.0.0", "c 1.0.0", "c 2.0.0"]);
});
