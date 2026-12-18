// How the server starts with its settings: every problem of every source on standard error and
// exit code 2, or the settings when all are right.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  settingsFromEnvironment,
  settingsFromObject,
  settingsWith,
} from "../../src/engine/index.ts";
import { settingsOrExit, SETTINGS_EXIT_CODE } from "../../src/server/settings.ts";

test("does not start on a wrong setting: every problem of every source, then exit 2", () => {
  let written = "";
  const stderr = { write: (text: string) => (written += text) };
  const result = settingsOrExit(
    [
      settingsFromObject({ limits: { budget: { page: 1 } } }, "the configuration file"),
      settingsFromEnvironment({ PAGESTONE_LIMITS_BUDGET_PAGES: "ten" }),
    ],
    stderr,
  );
  assert.equal(result, SETTINGS_EXIT_CODE);
  assert.equal(SETTINGS_EXIT_CODE, 2);
  assert.equal(
    written,
    [
      "The server does not start: 2 settings are wrong.",
      "the configuration file, limits.budget.page: There is no such setting. Did you mean pages?",
      'PAGESTONE_LIMITS_BUDGET_PAGES: "ten" is not a whole number of at least 0.',
      "",
    ].join("\n"),
  );
});

test("starts with the settings when all are right, and writes nothing", () => {
  let written = "";
  const result = settingsOrExit([settingsFromEnvironment({})], {
    write: (text: string) => (written += text),
  });
  assert.deepEqual(result, settingsWith());
  assert.equal(written, "");
});
