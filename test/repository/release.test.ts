// The rules of a release that a test can check before the tag (RELEASING.md): what the npm package
// may hold, and that a version in package.json is either unreleased (0.0.0, private) or has its
// section in the changelog. The build, the pack and the install in a clean folder are
// scripts/stage-package.ts, which CI runs as the job "package".
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { packProblems } from "../../scripts/stage-package.ts";

const root = new URL("../../", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("package.json", root), "utf8")) as {
  version: string;
  private?: boolean;
  bin?: Record<string, string>;
};

test("packProblems accepts the built modules, stylesheets, templates and the files npm adds", () => {
  assert.deepEqual(
    packProblems(
      [
        "LICENSE",
        "README.md",
        "package.json",
        "dist/engine/index.js",
        "dist/engine/index.d.ts",
        "dist/engine/tokens/generated/default.css",
        "dist/engine/templates/builtin/report.liquid",
      ],
      [
        "src/engine/index.ts",
        "src/engine/tokens/generated/default.css",
        "src/engine/templates/builtin/report.liquid",
      ],
    ),
    [],
  );
});

test("packProblems names sources, tests and anything else outside dist/", () => {
  assert.deepEqual(
    packProblems(
      ["package.json", "dist/engine/index.js", "src/engine/index.ts", "dist/engine/x.ts", ".env"],
      [],
    ),
    [
      "src/engine/index.ts does not belong in the package",
      "dist/engine/x.ts does not belong in the package",
      ".env does not belong in the package",
    ],
  );
});

test("packProblems names a file of src/ that is not TypeScript and is missing from dist/", () => {
  const sources = [
    "src/engine/index.ts",
    "src/engine/blocks/blocks.css",
    "src/engine/templates/builtin/report.liquid",
  ];
  const packed = ["package.json", "dist/engine/index.js", "dist/engine/blocks/blocks.css"];
  assert.deepEqual(packProblems(packed, sources), [
    "dist/engine/templates/builtin/report.liquid is missing: src/engine/templates/builtin/report.liquid is not in the package",
  ]);
  assert.deepEqual(
    packProblems([...packed, "dist/engine/templates/builtin/report.liquid"], sources),
    [],
  );
});

test("packProblems fails a package without a built module", () => {
  assert.deepEqual(packProblems(["package.json", "README.md"], []), ["dist/ holds no module"]);
});

test("the release build leaves out the design tokens' source, which only scripts/tokens.ts reads", () => {
  // the files tsc compiles into dist/, after tsconfig.build.json's include, exclude and imports
  const listed = spawnSync("npx", ["tsc", "-p", "tsconfig.build.json", "--listFilesOnly"], {
    cwd: fileURLToPath(root),
    encoding: "utf8",
    // npx is a script on Windows, which only a shell starts
    shell: process.platform === "win32",
  });
  assert.equal(listed.status, 0, listed.stderr);
  const compiled = listed.stdout.split(/\r?\n/).map((path) => path.replaceAll("\\", "/"));
  assert.ok(compiled.some((path) => path.endsWith("/src/engine/tokens/generated/default.ts")));
  assert.ok(!compiled.some((path) => path.endsWith("/src/engine/tokens/default.ts")));
});

test("package.json is unreleased and private, or released with its command and changelog section", () => {
  if (manifest.version === "0.0.0") {
    // the guard against an early publish; the release pull request of 0.1.0 removes it
    assert.equal(manifest.private, true, "version 0.0.0 stays private");
    return;
  }
  assert.notEqual(manifest.private, true, `version ${manifest.version} must not be private`);
  // the command `pagestone` is public interface (docs/versioning.md): a release ships it
  assert.ok(
    manifest.bin?.pagestone,
    `version ${manifest.version} has the command pagestone in bin`,
  );
  const changelog = readFileSync(new URL("CHANGELOG.md", root), "utf8");
  const heading = new RegExp(
    `^## \\[${manifest.version.replaceAll(".", "\\.")}\\] - \\d{4}-\\d{2}-\\d{2}$`,
    "m",
  );
  assert.match(changelog, heading, `CHANGELOG.md has "## [${manifest.version}] - <date>"`);
});
