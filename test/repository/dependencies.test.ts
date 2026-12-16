// Every dependency is pinned to one exact version, with the lock file committed (AGENTS.md, hard
// rules): a range would let an install pick up a release nobody read, and chart wrapper packages
// have been hijacked on npm before.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);

const SECTIONS = ["dependencies", "devDependencies", "optionalDependencies"] as const;
const EXACT = /^\d+\.\d+\.\d+$/;

type Manifest = Partial<Record<(typeof SECTIONS)[number], Record<string, string>>>;

/** Each dependency of the manifest that is not one exact version, as `section.name: range`. */
function rangeProblems(manifest: Manifest): string[] {
  return SECTIONS.flatMap((section) =>
    Object.entries(manifest[section] ?? {})
      .filter(([, range]) => !EXACT.test(range))
      .map(([name, range]) => `${section}.${name}: ${range}`),
  );
}

test("rangeProblems finds every range and accepts an exact version", () => {
  const manifest: Manifest = {
    dependencies: { exact: "1.2.3", caret: "^1.2.3", tilde: "~1.2.3", x: "1.x", tag: "latest" },
    devDependencies: { any: "*", above: ">=1.0.0", git: "github:owner/repo" },
    optionalDependencies: { prerelease: "1.2.3-beta.1" },
  };
  assert.deepEqual(rangeProblems(manifest), [
    "dependencies.caret: ^1.2.3",
    "dependencies.tilde: ~1.2.3",
    "dependencies.x: 1.x",
    "dependencies.tag: latest",
    "devDependencies.any: *",
    "devDependencies.above: >=1.0.0",
    "devDependencies.git: github:owner/repo",
    "optionalDependencies.prerelease: 1.2.3-beta.1",
  ]);
});

test("package.json pins every dependency to an exact version", () => {
  const manifest = JSON.parse(readFileSync(new URL("package.json", root), "utf8")) as Manifest;
  assert.deepEqual(rangeProblems(manifest), []);
});

test("the lock file is committed next to package.json", () => {
  assert.ok(existsSync(new URL("package-lock.json", root)));
});
