// The workflows that run the tests. Many tests print in a real Chromium and do not skip without one
// (test/engine/pdf/trap.ts), so every job that runs them installs Playwright's headless shell and
// loads the AppArmor profile that lets it start, as ci.yml's "Chromium" and "Chromium sandbox" steps
// do. The check is for presence, not for order or conditions. A job that only needs a green test
// run waits for ci.yml instead, as release.yml's build job does.
import assert from "node:assert/strict";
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
