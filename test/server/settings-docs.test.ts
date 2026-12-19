// The configuration page: its table is what scripts/settings.ts writes from the settings
// (`npm run settings`), and its example is what the server writes for the problems it shows.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PAGE, pageWith } from "../../scripts/settings.ts";
import { settingsFromEnvironment, settingsFromObject } from "../../src/engine/index.ts";
import { settingsOrExit } from "../../src/server/settings.ts";

const page = readFileSync(PAGE, "utf8");

test("the committed table is what scripts/settings.ts writes (npm run settings)", () => {
  assert.equal(page, pageWith(page));
});

test("the example of a server that does not start is what it writes", async () => {
  const shown = /```text\n([\s\S]*?)```/.exec(page)?.[1];
  // in the order the sources are read: the file, then the environment
  let written = "";
  await settingsOrExit(
    [
      settingsFromObject({ limits: { budget: { page: 100 } } }, "config.json"),
      settingsFromEnvironment({ PAGESTONE_LIMITS_BUDGET_PAGES: "5000" }),
    ],
    { PAGESTONE_LOG_FORMAT: "text" },
    { write: (text: string) => (written += text) },
  );
  assert.equal(shown, written);
});
