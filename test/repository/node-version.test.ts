// One Node.js major version for every place that runs Pagestone's code: .node-version holds it, CI
// installs it from there (actions/setup-node's node-version-file), and the container image's base
// image is of that major version. package.json's engines name the lowest release of that major version
// Pagestone runs on (jsdom needs 24.15.0), the Node.js types follow the major version, and the
// pages that name the minimum say the same as engines.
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

// engines as `>=major` or `>=major.minor.patch`
const minimum = /^>=(\d+)(?:\.(\d+)\.(\d+))?$/.exec(manifest.engines?.node ?? "");

test("package.json's engines require a release of that major version, not a later major", () => {
  assert.ok(minimum, `engines.node is ${String(manifest.engines?.node)}`);
  assert.equal(minimum[1], major);
});

test("the pages that name the minimum Node.js version say what engines says", () => {
  const [, minMajor = "", minor = "0"] = minimum ?? [];
  const named = minor === "0" ? minMajor : `${minMajor}.${minor}`;
  for (const page of ["PRODUCT.md", "docs/getting-started/index.md"]) {
    const text = readFileSync(new URL(page, root), "utf8");
    assert.match(text, new RegExp(`Node\\.js ${named.replace(".", "\\.")} or later`), page);
  }
});

test("the Node.js types are of that version, so the code uses no newer API", () => {
  assert.equal(manifest.devDependencies?.["@types/node"]?.split(".")[0], major);
});

test("the container image's base image is of that major version", () => {
  const dockerfile = readFileSync(new URL("docker/Dockerfile", root), "utf8");
  const bases = [...dockerfile.matchAll(/^FROM node:(\d+)-/gm)].map(([, version]) => version);
  assert.deepEqual(bases, [major]);
});
