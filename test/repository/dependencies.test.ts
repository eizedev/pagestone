// Every dependency is pinned to one exact version, with the lock file committed (AGENTS.md, hard
// rules): a range would let an install pick up a release nobody read, and chart wrapper packages
// have been hijacked on npm before.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);

const SECTIONS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
] as const;
// one version, a pre-release or build included; `npm:<name>@<version>` is an alias of one version
const EXACT = /^(npm:(@[\w.-]+\/)?[\w.-]+@)?\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;

interface Overrides {
  [name: string]: string | Overrides;
}
type Manifest = Partial<Record<(typeof SECTIONS)[number], Record<string, string>>> & {
  overrides?: Overrides;
};

// an override may name a direct dependency (`$eslint`), whose own version is pinned
const REFERENCE = /^\$[\w@/.-]+$/;

/** Each override that is not one exact version; an override can nest the overrides of a package. */
function overrideProblems(overrides: Overrides, path: string): string[] {
  return Object.entries(overrides).flatMap(([name, value]) =>
    typeof value === "string"
      ? EXACT.test(value) || REFERENCE.test(value)
        ? []
        : [`${path}.${name}: ${value}`]
      : overrideProblems(value, `${path}.${name}`),
  );
}

/** Each dependency of the manifest that is not one exact version, as `section.name: range`. */
function rangeProblems(manifest: Manifest): string[] {
  return [
    ...SECTIONS.flatMap((section) =>
      Object.entries(manifest[section] ?? {})
        .filter(([, range]) => !EXACT.test(range))
        .map(([name, range]) => `${section}.${name}: ${range}`),
    ),
    ...overrideProblems(manifest.overrides ?? {}, "overrides"),
  ];
}

test("rangeProblems finds every range and accepts an exact version", () => {
  const manifest: Manifest = {
    dependencies: { exact: "1.2.3", caret: "^1.2.3", tilde: "~1.2.3", x: "1.x", tag: "latest" },
    devDependencies: { any: "*", above: ">=1.0.0", git: "github:owner/repo" },
    optionalDependencies: { prerelease: "1.2.3-beta.1", build: "1.2.3+build.5" },
    peerDependencies: { alias: "npm:@scope/other@1.2.3", aliasRange: "npm:other@^1.2.3" },
    overrides: {
      exact: "1.2.3",
      reference: "$eslint",
      range: "^1.0.0",
      nested: { ".": "2.0.0", inner: "~2.0.0" },
    },
  };
  assert.deepEqual(rangeProblems(manifest), [
    "dependencies.caret: ^1.2.3",
    "dependencies.tilde: ~1.2.3",
    "dependencies.x: 1.x",
    "dependencies.tag: latest",
    "devDependencies.any: *",
    "devDependencies.above: >=1.0.0",
    "devDependencies.git: github:owner/repo",
    "peerDependencies.aliasRange: npm:other@^1.2.3",
    "overrides.range: ^1.0.0",
    "overrides.nested.inner: ~2.0.0",
  ]);
});

test("package.json pins every dependency to an exact version", () => {
  const manifest = JSON.parse(readFileSync(new URL("package.json", root), "utf8")) as Manifest;
  assert.deepEqual(rangeProblems(manifest), []);
});

test("the lock file is committed next to package.json", () => {
  assert.ok(existsSync(new URL("package-lock.json", root)));
});
