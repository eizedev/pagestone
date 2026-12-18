// The server configuration page: its table is what scripts/settings.ts writes from the settings
// (`npm run settings`), and its example is what the server writes for the problems it shows.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PAGE, pageWith } from "../../scripts/settings.ts";
import {
  problemsText,
  settingsFromEnvironment,
  settingsFromObject,
} from "../../src/server/settings-check.ts";

const page = readFileSync(PAGE, "utf8");

test("the committed table is what scripts/settings.ts writes (npm run settings)", () => {
  assert.equal(page, pageWith(page));
});

test("the example of a server that does not start is what it writes", () => {
  const shown = /```text\n([\s\S]*?)```/.exec(page)?.[1];
  const problems = [
    ...settingsFromEnvironment({ PAGESTONE_LIMITS_BUDGET_PAGES: "ten" }).problems,
    ...settingsFromObject({ limits: { budget: { page: 100 } } }, "the configuration file").problems,
  ];
  assert.equal(shown, problemsText(problems));
});
