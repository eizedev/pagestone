// The workflows that run the tests. Many tests print in a real Chromium and do not skip without one
// (test/engine/pdf/trap.ts), so every job that runs them installs Playwright's headless shell and
// loads the AppArmor profile that lets it start, as ci.yml's "Chromium" and "Chromium sandbox" steps
// do. The check is for presence, not for order or conditions. A job that only needs a green test
// run waits for ci.yml instead, as release.yml's build job does.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { jobs } from "./workflow-jobs.ts";

const folder = new URL("../../.github/workflows/", import.meta.url);
const TESTS = /\b(npm (?:run )?(?:test|golden|mutation)|npm t|node --test)\b/;
const BROWSER = [
  "npx playwright-core install chromium-headless-shell",
  "apparmor_parser --replace /etc/apparmor.d/chrome-headless-shell",
];

test("jobs splits a workflow at its job keys", () => {
  const workflow =
    "on: push\njobs:\n  a:\n    steps:\n      # npm test\n      - run: x\n  b-c:\n    steps: []\n";
  assert.deepEqual([...jobs(workflow).keys()], ["a", "b-c"]);
  assert.doesNotMatch(jobs(workflow).get("a") ?? "", TESTS);
});

test("every job that runs the tests installs the print browser and its sandbox profile", () => {
  const files = readdirSync(folder).filter((file) => /\.ya?ml$/.test(file));
  for (const file of files) {
    for (const [name, code] of jobs(readFileSync(new URL(file, folder), "utf8"))) {
      const run = TESTS.exec(code);
      if (!run) continue;
      // a matrix names its commands before the steps, so the order is not checked
      assert.ok(
        BROWSER.every((step) => code.includes(step)),
        `${file}, job "${name}", runs ${run[0]} without installing the print browser`,
      );
    }
  }
});

test("a Dependabot pull request runs CI only when the label run-ci is added", () => {
  const read = (file: string) => readFileSync(new URL(file, folder), "utf8");
  const condition = [
    "github.event_name != 'pull_request' ||",
    "github.event.pull_request.user.login != 'dependabot[bot]' ||",
    "(github.event.action == 'labeled' && github.event.label.name == 'run-ci')",
  ].join("\n      ");
  const gated = (file: string, job: string) => {
    assert.ok(
      jobs(read(file)).get(job)?.includes(`if: >-\n      ${condition}\n`),
      `${file} ${job}`,
    );
  };
  gated("ci.yml", "gate");
  // it runs on its own, outside ci.yml, and installs what the update brings
  gated("authentik.yml", "authentik");
  gated("gitlab.yml", "gitlab");
  for (const [name, code] of jobs(read("ci.yml"))) {
    if (name !== "gate") assert.match(code, /^ {4}needs: (?:gate$|\[gate[,\]])/m, name);
    // a job with one of these functions runs although gate was skipped
    if (name !== "done")
      assert.doesNotMatch(
        code.split(/^ {4}steps:/m)[0] ?? "",
        /\b(?:always|cancelled|failure)\(\)/,
        name,
      );
  }
});

// GitHub counts a skipped job as passed, so one job looks at all the others and fails unless each passed
test("done passes only when every other job passed", () => {
  const ci = jobs(readFileSync(new URL("ci.yml", folder), "utf8"));
  const done = ci.get("done") ?? "";
  assert.match(done, /^ {4}if: always\(\)$/m);
  const needs = /^ {4}needs: \[(.*)\]$/m.exec(done)?.[1]?.split(", ") ?? [];
  assert.deepEqual(needs.sort(), [...ci.keys()].filter((name) => name !== "done").sort());
  assert.ok(done.includes("RESULTS: ${{ join(needs.*.result, ' ') }}"));
  const script = done.split("run: |\n")[1] ?? "";
  const passes = (...results: string[]) =>
    spawnSync("bash", ["-e", "-c", script], {
      env: { PATH: process.env["PATH"], RESULTS: results.join(" ") },
    }).status === 0;
  assert.ok(passes("success", "success"));
  for (const result of ["failure", "cancelled", "skipped"]) {
    assert.ok(!passes("success", result, "success"), result);
  }
});

test("the image is signed and tagged only after the image check passed on the pushed digest", () => {
  const read = (file: string) => readFileSync(new URL(file, folder), "utf8");
  const publish = jobs(read("image-publish.yml"));
  const push = publish.get("publish") ?? "";
  // the push names no tag: an image that fails its check gets none
  assert.match(push, /push-by-digest=true/);
  assert.doesNotMatch(push, /^\s+tags:/m);
  assert.doesNotMatch(push, /cosign sign|imagetools create/);
  const check = publish.get("check") ?? "";
  assert.match(check, /uses: \.\/\.github\/workflows\/image-check\.yml/);
  assert.match(check, /image: \$\{\{ needs\.publish\.outputs\.image \}\}/);
  const tags = publish.get("tags") ?? "";
  assert.match(tags, /needs: \[publish, check\]/);
  // it signs and tags the digest that was checked, and nothing skips the check before it
  assert.match(tags, /DIGEST: \$\{\{ needs\.publish\.outputs\.digest \}\}/);
  for (const job of ["check", "tags", "scan"]) {
    assert.doesNotMatch(publish.get(job) ?? "", /^ {4}if:/m, job);
  }
  assert.match(tags, /cosign sign/);
  assert.match(tags, /imagetools create/);
  assert.match(publish.get("scan") ?? "", /needs: \[publish, tags\]/);
  // given an image, the check pulls it instead of building one
  const steps = (jobs(read("image-check.yml")).get("image") ?? "").split(/^ {6}- /m);
  const build = steps.find((step) => step.startsWith("name: Build\n")) ?? "";
  assert.match(build, /if: inputs\.image == ''/);
  assert.ok(
    steps.some((step) => /docker pull "\$IMAGE"/.test(step) && /inputs\.image != ''/.test(step)),
  );
});

test("a published release is announced by a job with only the rights it needs", () => {
  const workflow = readFileSync(new URL("announce.yml", folder), "utf8");
  assert.match(workflow, /^ {2}release:\n {4}types: \[published\]$/m);
  // the workflow has no rights of its own; the one job asks for exactly two
  assert.match(workflow, /^permissions: \{\}$/m);
  const job = jobs(workflow).get("discussion") ?? "";
  const rights = [...job.matchAll(/^ {6}[a-z-]+: (?:read|write)$/gm)].map((m) => m[0].trim());
  assert.deepEqual(rights, ["contents: write", "discussions: write"]);
  // values of the release reach the shell through env:, never as an expression inside the script
  const script = job.slice(job.indexOf("run: |"));
  assert.ok(script.length > 6, "the job has no script");
  assert.doesNotMatch(script, /\$\{\{/);
});
