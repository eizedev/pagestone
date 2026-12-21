// The build and release promises of the security baseline (docs/security.md, "Build and release"):
// every action is pinned by its commit, the npm package is published with provenance and no npm
// token, each pushed image carries provenance and an SBOM and is signed, and every image is
// scanned, with a fixable critical or high finding stopping a release's image before its push.
// The checks read the workflow files as text: they prove that the steps are there, not that a run
// took them.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { jobs, stepsUsing } from "./workflow-jobs.ts";

const github = new URL("../../.github/", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, github), "utf8");
const SCAN = "./.github/actions/scan-image";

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

/** The job `name` of a workflow, which must exist. */
function job(file: string, name: string): string {
  const found = jobs(read(`workflows/${file}`)).get(name);
  assert.ok(found !== undefined, `${file} has the job ${name}`);
  return found;
}

test("every action a workflow or an action uses is pinned by its commit", () => {
  for (const file of workflowFiles()) {
    for (const line of read(file).split("\n")) {
      const used = /^\s*(?:-\s+)?uses:\s*["']?([^"'\s#]+)/.exec(line)?.[1];
      if (used === undefined || used.startsWith("./")) continue;
      assert.match(used, /@[0-9a-f]{40}$/, `${file}: ${used} is not pinned by its commit`);
    }
  }
});

test("the npm package is published with provenance through trusted publishing, without an npm token", () => {
  const publish = job("release.yml", "publish");
  assert.match(publish, /^\s*id-token: write\s*$/m);
  assert.match(publish, /npm stage publish [^\n]*--provenance/);
  assert.doesNotMatch(publish, /secrets\.|NPM_TOKEN|NODE_AUTH_TOKEN/);
});

test("the image's index carries the labels as annotations, which GHCR shows the description from", () => {
  const publish = job("image-publish.yml", "publish");
  assert.match(publish, /echo "org\.opencontainers\.image\.description=\$\(node -p/);
  assert.match(
    publish,
    /echo "annotations<<END"\n\s*while [^\n]*echo "index:\$label"[^\n]*"\$labels"\n/,
  );
  assert.match(publish, /^\s*annotations: \$\{\{ steps\.meta\.outputs\.annotations \}\}\s*$/m);
});

test("the image is pushed with a provenance and an SBOM attestation, and its digest is signed with cosign", () => {
  const publish = read("workflows/image-publish.yml");
  assert.match(publish, /^\s*outputs: type=image,[^\n]*,push=true\s*$/m);
  assert.match(publish, /^\s*provenance: mode=max\s*$/m);
  assert.match(publish, /^\s*sbom: true\s*$/m);
  assert.match(publish, /^\s*run: cosign sign --yes "\$IMAGE@\$DIGEST"\s*$/m);
  // the release and the weekly rebuild publish through this workflow, after its check
  assert.match(job("release.yml", "image"), /uses: \.\/\.github\/workflows\/image-publish\.yml/);
  assert.match(job("release.yml", "image"), /needs: \[build, image-check\]/);
  assert.match(job("image.yml", "publish"), /uses: \.\/\.github\/workflows\/image-publish\.yml/);
});

test("a fixable critical or high finding fails a scan unless its caller says otherwise", () => {
  const action = read("actions/scan-image/action.yml");
  assert.match(action, /grype" "\$IMAGE" --only-fixed/);
  assert.match(
    action,
    /- name: No critical or high finding with a fix\n\s+if: inputs\.fail == 'true'\n[\s\S]*?test "\$BLOCKING" = 0 \|\|/,
  );
  assert.match(action, /fail:\n\s+description:[^\n]*\n\s+default: "true"/);
});

test("every image is scanned, and a release's image is checked with a blocking scan before its push", () => {
  const scans: Record<string, string[]> = {
    "image-check.yml": ["image"],
    "image-publish.yml": ["scan"],
    "image.yml": ["scan"],
  };
  for (const [file, names] of Object.entries(scans)) {
    for (const name of names) {
      const steps = stepsUsing(job(file, name), SCAN);
      assert.equal(steps.length, 1, `${file}, job ${name}, scans once`);
      for (const step of steps) {
        assert.doesNotMatch(step, /^\s*if:/m, `${file}: the scan step runs always`);
        // a scan fails on such a finding, or as its caller's scan-blocks says
        const fail = /^\s*fail:\s*(.+)$/m.exec(step)?.[1]?.trim();
        assert.ok(
          fail === undefined || fail === "${{ inputs.scan-blocks }}",
          `${file}: fail ${String(fail)}`,
        );
      }
    }
  }
  // scan-blocks is on unless a caller turns it off, and the release and CI do not
  assert.match(
    read("workflows/image-check.yml"),
    /scan-blocks:\n(?:\s+[a-z]+:[^\n]*\n)*?\s+default: true/,
  );
  assert.doesNotMatch(job("release.yml", "image-check"), /scan-blocks/);
  assert.doesNotMatch(read("workflows/ci.yml"), /scan-blocks/);
});
