// The pulls of a pushed image in a release (image-publish.yml, image-check.yml): a failed pull is
// tried again, three attempts in all, and nothing else is. A failure of the image itself stops the
// release at once. The steps' own scripts run here with a stand-in for docker.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { jobs } from "./workflow-jobs.ts";

const IMAGE = "ghcr.io/eizedev/pagestone";
const DIGEST = `sha256:${"0".repeat(64)}`;

/** The script of the step `name` in a job, as the runner gives it to bash. */
function script(file: string, job: string, name: string): string {
  const workflow = readFileSync(
    new URL(`../../.github/workflows/${file}`, import.meta.url),
    "utf8",
  );
  const steps = (jobs(workflow).get(job) ?? "").split(/^ {6}- /m);
  const step = steps.find((text) => text.startsWith(`name: ${name}\n`)) ?? "";
  const run = step.split(/^ {8}run: \|\n/m)[1];
  assert.ok(run, `${file}, job ${job}, has the step "${name}" with a script`);
  return run;
}

interface Step {
  file: string;
  job: string;
  name: string;
  /** What the workflow gives the step as IMAGE: the repository, or the image by its digest. */
  image: string;
  /** Every docker command of a run without a fault, in order. */
  commands: string[];
}

/** Names a step in a failed assertion. */
const where = ({ file, job }: Step): string => `${file}, job ${job}`;

const PUSHED: Step = {
  file: "image-publish.yml",
  job: "publish",
  name: "The pushed image runs on both platforms",
  image: IMAGE,
  commands: ["linux/amd64", "linux/arm64"].flatMap((platform) => [
    `pull --platform ${platform} ${IMAGE}@${DIGEST}`,
    // never pulls itself, so a broken connection cannot fail it
    `run --rm --pull never --platform ${platform} --entrypoint pagestone ${IMAGE}@${DIGEST} --version`,
  ]),
};
const STEPS: Step[] = [
  PUSHED,
  {
    file: "image-publish.yml",
    job: "scan",
    name: "Pull the pushed image for this runner's platform",
    image: IMAGE,
    commands: [`pull ${IMAGE}@${DIGEST}`],
  },
  {
    file: "image-check.yml",
    job: "image",
    name: "Pull the pushed image for this runner's platform",
    image: `${IMAGE}@${DIGEST}`,
    commands: [`pull ${IMAGE}@${DIGEST}`, `tag ${IMAGE}@${DIGEST} pagestone`],
  },
];

/**
 * Runs a step's script with a docker that fails each command of `failing` as often as it says, and
 * whose image prints `prints`. Returns the exit code and the docker commands in order.
 */
function run(t: TestContext, step: Step, failing: Record<string, number> = {}, prints = "1.2.3") {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-pull-"));
  t.after(() => {
    rmSync(dir, { recursive: true });
  });
  const program = (name: string, body: string) => {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  program("sleep", "exit 0");
  const faults = Object.entries(failing).map(
    ([command, times]) => `"${command}") test "$count" -gt ${String(times)} || exit 1 ;;`,
  );
  program(
    "docker",
    `echo "$*" >> "${dir}/calls"
count=$(grep -cxF -- "$*" "${dir}/calls")
case "$*" in
${faults.join("\n")}
esac
if [ "$1" = run ]; then echo "${prints}"; fi`,
  );
  const { status } = spawnSync("bash", ["-e", "-c", script(step.file, step.job, step.name)], {
    env: {
      PATH: `${dir}:${process.env["PATH"] ?? ""}`,
      IMAGE: step.image,
      DIGEST,
      VERSION: "1.2.3",
    },
  });
  return { status, commands: readFileSync(join(dir, "calls"), "utf8").trim().split("\n") };
}

test("each step pulls the pushed digest, and the release runs it on both platforms", (t) => {
  for (const step of STEPS)
    assert.deepEqual(run(t, step), { status: 0, commands: step.commands }, where(step));
});

test("a pull that breaks twice is repeated, and one that breaks three times stops the job", (t) => {
  for (const step of STEPS) {
    for (const [index, pull] of step.commands.entries()) {
      if (!pull.startsWith("pull ")) continue;
      const before = step.commands.slice(0, index);
      const after = step.commands.slice(index + 1);
      const twice = run(t, step, { [pull]: 2 });
      assert.deepEqual(
        twice,
        { status: 0, commands: [...before, pull, pull, pull, ...after] },
        where(step),
      );
      const thrice = run(t, step, { [pull]: 3 });
      assert.deepEqual(thrice, { status: 1, commands: [...before, pull, pull, pull] }, where(step));
    }
  }
});

test("an image that fails or prints another version stops the release at once", (t) => {
  const [pull = "", start = ""] = PUSHED.commands;
  assert.deepEqual(run(t, PUSHED, { [start]: 1 }), { status: 1, commands: [pull, start] });
  assert.deepEqual(run(t, PUSHED, {}, "1.2.4"), { status: 1, commands: [pull, start] });
});
