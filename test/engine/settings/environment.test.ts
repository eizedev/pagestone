// The server's settings from the PAGESTONE_LIMITS_ variables: each is checked against its
// setting, and each problem names the variable.
import assert from "node:assert/strict";
import { test } from "node:test";
import { settingsFromEnvironment } from "../../../src/engine/settings/check.ts";
import { linesOf, settingsOf } from "./helpers.ts";
test("sets a limit; an empty variable counts as not set; spaces around are dropped", () => {
  const settings = settingsOf(
    settingsFromEnvironment({
      PAGESTONE_LIMITS_BUDGET_PAGES: " 250 ",
      PAGESTONE_LIMITS_BLOCK_TABLE_ROWS: "",
    }),
  );
  assert.equal(settings.budget.pages, 250);
  assert.deepEqual(settings.blockLimits, {});
});

test("leaves the other PAGESTONE_ variables to their own readers", () => {
  const layer = settingsFromEnvironment({
    PAGESTONE_BRANDING_NAME: "Reports",
    PAGESTONE_CLI_NAME: "reports",
    PAGESTONE_LIMITSX: "1",
  });
  assert.deepEqual(layer, { values: {}, problems: [] });
});

test("refuses what is not a whole number in range, and names the variable", () => {
  const layer = settingsFromEnvironment({
    PAGESTONE_LIMITS_BUDGET_PAGES: "ten",
    PAGESTONE_LIMITS_BUDGET_IMAGES: "-1",
    PAGESTONE_LIMITS_BLOCK_TABLE_ROWS: "0",
    PAGESTONE_LIMITS_JOB_TIMEOUT_MS: "1e3",
    PAGESTONE_LIMITS_REQUEST_BYTES: "1.5",
  });
  assert.deepEqual(linesOf(layer), [
    'PAGESTONE_LIMITS_BUDGET_PAGES: "ten" is not a whole number of at least 0.',
    'PAGESTONE_LIMITS_BUDGET_IMAGES: "-1" is not a whole number of at least 0.',
    'PAGESTONE_LIMITS_BLOCK_TABLE_ROWS: "0" is not a whole number of at least 1.',
    'PAGESTONE_LIMITS_JOB_TIMEOUT_MS: "1e3" is not a whole number from 1 to 2147483647.',
    'PAGESTONE_LIMITS_REQUEST_BYTES: "1.5" is not a whole number of at least 1.',
  ]);
});

test("a variable that names no setting is a problem, with the one probably meant", () => {
  const layer = settingsFromEnvironment({
    PAGESTONE_LIMITS_BUDGET_PAGE: "200",
    PAGESTONE_LIMITS_SOMETHING_ELSE: "1",
  });
  assert.deepEqual(linesOf(layer), [
    "PAGESTONE_LIMITS_BUDGET_PAGE: There is no such setting. Did you mean PAGESTONE_LIMITS_BUDGET_PAGES?",
    "PAGESTONE_LIMITS_SOMETHING_ELSE: There is no such setting.",
  ]);
});

test("quotes a wrong value short and without control characters", () => {
  const layer = settingsFromEnvironment({
    PAGESTONE_LIMITS_BUDGET_PAGES: `\u001b[2J${"9".repeat(30)}x${"9".repeat(30)}`,
  });
  assert.deepEqual(linesOf(layer), [
    `PAGESTONE_LIMITS_BUDGET_PAGES: "[2J${"9".repeat(30)}x${"9".repeat(6)}..." is not a whole number of at least 0.`,
  ]);
});

test("a whole number above what a setting can hold says so", () => {
  const layer = settingsFromEnvironment({
    PAGESTONE_LIMITS_BUDGET_PAGES: "99999999999999999999",
    PAGESTONE_LIMITS_JOB_TIMEOUT_MS: "2147483648",
  });
  assert.deepEqual(linesOf(layer), [
    'PAGESTONE_LIMITS_BUDGET_PAGES: "99999999999999999999" is too large to be held exactly.',
    'PAGESTONE_LIMITS_JOB_TIMEOUT_MS: "2147483648" is more than 2147483647, the most it can be.',
  ]);
});

test("a variable of the API tokens is a problem: they are set only in the file", () => {
  assert.deepEqual(linesOf(settingsFromEnvironment({ PAGESTONE_AUTH_TOKENS: "[]" })), [
    "PAGESTONE_AUTH_TOKENS: This is set only in the configuration file, never in a variable.",
  ]);
});
