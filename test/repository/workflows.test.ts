// The workflows that run the tests. Many tests print in a real Chromium and do not skip without one
// (test/engine/pdf/trap.ts), so every job that runs them installs Playwright's headless shell,
// as ci.yml's "Chromium" step does. A job that only needs a green test run waits for ci.yml instead,
// as release.yml's build job does.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const folder = new URL("../../.github/workflows/", import.meta.url);
const TESTS = /\b(npm test|npm run golden|npm run mutation)\b/;
const BROWSER = "npx playwright-core install chromium-headless-shell";

/** The jobs of a workflow by name, each as the lines below its key, comments left out. */
function jobs(workflow: string): Map<string, string> {
  const found = new Map<string, string>();
  const body = workflow.split(/^jobs:\n/m)[1] ?? "";
  for (const part of body.split(/^(?= {2}[\w-]+:\s*$)/m)) {
    const [, name = ""] = /^ {2}([\w-]+):/.exec(part) ?? [];
    const code = part
      .split("\n")
      .filter((line) => !/^\s*#/.test(line))
      .join("\n");
    if (name) found.set(name, code);
  }
  return found;
}

test("jobs splits a workflow at its job keys", () => {
  const workflow =
    "on: push\njobs:\n  a:\n    steps:\n      # npm test\n      - run: x\n  b-c:\n    steps: []\n";
  assert.deepEqual([...jobs(workflow).keys()], ["a", "b-c"]);
  assert.doesNotMatch(jobs(workflow).get("a") ?? "", TESTS);
});

test("every job that runs the tests installs the print browser", () => {
  const files = readdirSync(folder).filter((file) => file.endsWith(".yml"));
  for (const file of files) {
    for (const [name, code] of jobs(readFileSync(new URL(file, folder), "utf8"))) {
      const run = TESTS.exec(code);
      if (!run) continue;
      // a matrix names its commands before the steps, so the install is not checked for its order
      assert.ok(
        code.includes(BROWSER),
        `${file}, job "${name}", runs ${run[0]} without installing the print browser`,
      );
    }
  }
});
