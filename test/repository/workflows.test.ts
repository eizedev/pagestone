// The workflows that run the tests. Many tests print in a real Chromium and do not skip without one
// (test/engine/pdf/trap.ts), so every job that runs them installs Playwright's headless shell and
// loads the AppArmor profile that lets it start, as ci.yml's "Chromium" and "Chromium sandbox" steps
// do. The check is for presence, not for order or conditions. A job that only needs a green test
// run waits for ci.yml instead, as release.yml's build job does.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const folder = new URL("../../.github/workflows/", import.meta.url);
const TESTS = /\b(npm (?:run )?(?:test|golden|mutation)|npm t|node --test)\b/;
const BROWSER = [
  "npx playwright-core install chromium-headless-shell",
  "apparmor_parser --replace /etc/apparmor.d/chrome-headless-shell",
];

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
