// One Node.js major version for every place that runs Pagestone's code: .node-version holds it, CI
// installs it from there (actions/setup-node's node-version-file), and the container image (#37) is
// to take it from there too. package.json's engines and the Node.js types follow it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const major = readFileSync(new URL(".node-version", root), "utf8").trim();

interface Manifest {
  engines?: { node?: string };
  devDependencies?: Record<string, string>;
}
const manifest = JSON.parse(readFileSync(new URL("package.json", root), "utf8")) as Manifest;

test(".node-version holds a major version only", () => {
  assert.match(major, /^\d+$/);
});

test("package.json's engines require that version or later", () => {
  assert.equal(manifest.engines?.node, `>=${major}`);
});

test("the Node.js types are of that version, so the code uses no newer API", () => {
  assert.equal(manifest.devDependencies?.["@types/node"]?.split(".")[0], major);
});
