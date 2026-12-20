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

test("leaves the other PAGESTONE_ variables to their own readers, and names those nothing reads", () => {
  const layer = settingsFromEnvironment({
    PAGESTONE_CONFIG: "config.json",
    PAGESTONE_CLI_NAME: "reports",
    PAGESTONE_REPORTS: "../examples",
    PAGESTONE_CONFIG_DIR: "./pagestone",
    PAGESTONE_LIMITSX: "1",
    PAGESTONE_PORT: "9999",
    PAGESTONE_CONFIG_FILE: "/x",
    PAGESTONE_TOKEN: "",
    "PAGESTONE_\u001bTOKEN": "abc",
    HOME: "/home",
    // what Kubernetes sets for a Service named pagestone
    PAGESTONE_SERVICE_HOST: "10.0.0.1",
    PAGESTONE_SERVICE_PORT: "8080",
    PAGESTONE_SERVICE_PORT_HTTP: "8080",
    PAGESTONE_PORT_8080_TCP: "tcp://10.0.0.1:8080",
    PAGESTONE_PORT_8080_TCP_ADDR: "10.0.0.1",
  });
  assert.deepEqual(layer.values, {});
  assert.deepEqual(layer.problems, []);
  // by name, with the one probably meant; an empty one counts as not set, as for a setting
  assert.deepEqual(layer.unread, [
    { variable: "PAGESTONE_LIMITSX" },
    { variable: "PAGESTONE_PORT", nearest: "PAGESTONE_SERVER_PORT" },
    { variable: "PAGESTONE_CONFIG_FILE", nearest: "PAGESTONE_CONFIG" },
    { variable: "PAGESTONE_TOKEN" },
  ]);
});

test("names a variable nothing reads in any case, and points only at variables something reads", () => {
  const layer = settingsFromEnvironment({
    pagestone_server_port: "9999",
    PAGESTONE_port: "9999",
    // PAGESTONE_CONFIG_DIR is the Compose files', never the server's
    PAGESTONE_CONFIG_DIRR: "./x",
  });
  assert.deepEqual(layer.problems, []);
  assert.deepEqual(layer.unread, [
    { variable: "pagestone_server_port", nearest: "PAGESTONE_SERVER_PORT" },
    { variable: "PAGESTONE_port", nearest: "PAGESTONE_SERVER_PORT" },
    { variable: "PAGESTONE_CONFIG_DIRR", nearest: "PAGESTONE_CONFIG" },
  ]);
});

test("leaves out what Kubernetes sets for a Service, where PAGESTONE_PORT holds an address", () => {
  const layer = settingsFromEnvironment({ PAGESTONE_PORT: "tcp://10.0.0.1:8080" });
  assert.deepEqual(layer.unread, []);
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
    'PAGESTONE_LIMITS_BUDGET_PAGES: "ten" is not a whole number from 0 to 2400.',
    'PAGESTONE_LIMITS_BUDGET_IMAGES: "-1" is not a whole number from 0 to 1000.',
    'PAGESTONE_LIMITS_BLOCK_TABLE_ROWS: "0" is not a whole number from 1 to 60000.',
    'PAGESTONE_LIMITS_JOB_TIMEOUT_MS: "1e3" is not a whole number from 1 to 600000.',
    'PAGESTONE_LIMITS_REQUEST_BYTES: "1.5" is not a whole number from 1 to 268435456.',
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
    `PAGESTONE_LIMITS_BUDGET_PAGES: "[2J${"9".repeat(30)}x${"9".repeat(6)}..." is not a whole number from 0 to 2400.`,
  ]);
});

test("a whole number above what a setting can hold says so, with why", () => {
  const layer = settingsFromEnvironment({
    PAGESTONE_JOBS_MAX_QUEUED: "99999999999999999999",
    PAGESTONE_JOBS_TTL_MS: "2147483648",
    PAGESTONE_LIMITS_REQUEST_BYTES: "268435457",
  });
  assert.deepEqual(linesOf(layer), [
    'PAGESTONE_JOBS_MAX_QUEUED: "99999999999999999999" is too large to be held exactly.',
    'PAGESTONE_JOBS_TTL_MS: "2147483648" is more than 2147483647, the most it can be: the longest timer Node.js keeps.',
    'PAGESTONE_LIMITS_REQUEST_BYTES: "268435457" is more than 268435456, the ceiling of limits.requestBytes, measured in a container of 2 CPUs and 2 GiB: a request of 256 MiB took 1205 MiB, and one of 512 MiB killed the server. A higher ceiling needs a new measurement; "Ceilings" in the configuration reference says how.',
  ]);
});

test("a variable of the API tokens is a problem: they are set only in the file", () => {
  assert.deepEqual(linesOf(settingsFromEnvironment({ PAGESTONE_AUTH_TOKENS: "[]" })), [
    "PAGESTONE_AUTH_TOKENS: This is set only in the configuration file, never in a variable.",
  ]);
});
