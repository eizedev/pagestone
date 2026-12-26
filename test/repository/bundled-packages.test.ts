// The manifests by which scanners find the packages inside the builds of Mermaid and ECharts
// (scripts/bundled-packages.ts).
import assert from "node:assert/strict";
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
