// The build and release promises of the security baseline (docs/security.md, "Build and release"):
// every action is pinned by its commit, the npm package is published with provenance and no stored
// token, each pushed image carries provenance and an SBOM and is signed, and every image is
// scanned. The checks read the workflow files as text: they prove that the steps are there, not
// that a run took them.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const github = new URL("../../.github/", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, github), "utf8");

/** The workflows and the repository's own actions, by their path under .github/. */
function workflowFiles(): string[] {
  const workflows = readdirSync(new URL("workflows/", github))
    .filter((file) => /\.ya?ml$/.test(file))
    .map((file) => `workflows/${file}`);
  const actions = readdirSync(new URL("actions/", github)).map(
    (folder) => `actions/${folder}/action.yml`,
  );
  return [...workflows, ...actions];
}

/** A file's lines without their comments. */
const code = (text: string): string[] => text.split("\n").map((line) => line.replace(/#.*$/, ""));

test("every action a workflow or an action uses is pinned by its commit", () => {
  for (const file of workflowFiles()) {
    for (const line of code(read(file))) {
      const used = /^\s*(?:-\s+)?uses:\s*["']?([^"'\s]+)/.exec(line)?.[1];
      if (used === undefined || used.startsWith("./")) continue;
      assert.match(used, /@[0-9a-f]{40}$/, `${file}: ${used} is not pinned by its commit`);
    }
  }
});

test("the npm package is published with provenance through trusted publishing, without a stored token", () => {
  const release = code(read("workflows/release.yml")).join("\n");
  assert.match(release, /^\s*id-token: write\s*$/m);
  assert.match(release, /npm stage publish [^\n]*--provenance/);
  assert.doesNotMatch(release, /NPM_TOKEN|NODE_AUTH_TOKEN/);
});

test("the image is pushed with a provenance and an SBOM attestation, and its digest is signed with cosign", () => {
  const publish = code(read("workflows/image-publish.yml")).join("\n");
  assert.match(publish, /^\s*push: true\s*$/m);
  assert.match(publish, /^\s*provenance: mode=max\s*$/m);
  assert.match(publish, /^\s*sbom: true\s*$/m);
  assert.match(publish, /cosign sign --yes "\$IMAGE@\$DIGEST"/);
  // the weekly rebuild publishes through the same workflow
  assert.match(read("workflows/image.yml"), /uses: \.\/\.github\/workflows\/image-publish\.yml/);
});

test("every image built, pushed or published is scanned, and a fixable critical or high finding fails", () => {
  for (const file of ["image-check.yml", "image-publish.yml", "image.yml"]) {
    const workflow = code(read(`workflows/${file}`)).join("\n");
    assert.match(workflow, /uses: \.\/\.github\/actions\/scan-image/, file);
  }
  const action = read("actions/scan-image/action.yml");
  assert.match(action, /fail:\n(?:\s+description:[^\n]*\n)?\s+default: "true"/);
});
