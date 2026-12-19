// How the server starts with its settings: every problem of every source on standard error and
// exit code 2, or the settings when all are right.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  builtinTemplates,
  settingsFromEnvironment,
  settingsFromObject,
  settingsWith,
} from "../../src/engine/index.ts";
import { settingsOrExit, SETTINGS_EXIT_CODE } from "../../src/server/settings.ts";

test("does not start on a wrong setting: every problem of every source, then exit 2", async () => {
  // as text on a terminal
  let written = "";
  const stderr = { write: (text: string) => (written += text) };
  const result = await settingsOrExit(
    [
      settingsFromObject({ limits: { budget: { page: 1 } } }, "the configuration file"),
      settingsFromEnvironment({ PAGESTONE_LIMITS_BUDGET_PAGES: "ten" }),
    ],
    {},
    { ...stderr, isTTY: true },
  );
  assert.equal(result, SETTINGS_EXIT_CODE);
  assert.equal(SETTINGS_EXIT_CODE, 2);
  assert.equal(
    written,
    [
      "The server does not start: 2 settings are wrong.",
      "the configuration file, limits.budget.page: There is no such setting. Did you mean pages?",
      'PAGESTONE_LIMITS_BUDGET_PAGES: "ten" is not a whole number from 0 to 2400.',
      "",
    ].join("\n"),
  );
});

test("starts with the settings when all are right, the built-in templates read, and writes nothing", async () => {
  let written = "";
  const result = await settingsOrExit(
    [settingsFromEnvironment({})],
    {},
    {
      write: (text: string) => (written += text),
    },
  );
  const templates = { dir: "", catalogue: builtinTemplates() };
  assert.deepEqual(result, { ...settingsWith(), templates });
  assert.equal(written, "");
});

test("writes the problems as JSON lines where standard error is no terminal, or JSON is asked for", async () => {
  const layers = [settingsFromEnvironment({ PAGESTONE_LIMITS_BUDGET_PAGES: "ten" })];
  const cases: [NodeJS.ProcessEnv, boolean | undefined][] = [
    [{}, undefined],
    [{ PAGESTONE_LOG_FORMAT: "json" }, true],
    // a wrong format is no reason to leave the default: auto, here no terminal
    [{ PAGESTONE_LOG_FORMAT: "xml" }, false],
  ];
  for (const [env, isTTY] of cases) {
    let written = "";
    await settingsOrExit(layers, env, { write: (text: string) => (written += text), isTTY });
    const lines = written
      .trimEnd()
      .split("\n")
      .map((text) => JSON.parse(text) as Record<string, unknown>);
    assert.deepEqual(
      lines.map(({ level, event, code, msg, message }) => [level, event, code, msg, message]),
      [
        [
          "error",
          "error",
          "settings-invalid",
          "The server does not start: 1 setting is wrong.",
          "The server does not start: 1 setting is wrong.",
        ],
        [
          "error",
          "error",
          "settings-invalid",
          'PAGESTONE_LIMITS_BUDGET_PAGES: "ten" is not a whole number from 0 to 2400.',
          'PAGESTONE_LIMITS_BUDGET_PAGES: "ten" is not a whole number from 0 to 2400.',
        ],
      ],
      JSON.stringify(env),
    );
    assert.equal(lines[0]?.service, "pagestone-server");
  }
  for (const [env, isTTY] of [
    [{ PAGESTONE_LOG_FORMAT: "text" }, false],
    [{ PAGESTONE_LOG_FORMAT: "xml" }, true],
  ] as const) {
    let text = "";
    await settingsOrExit(layers, env, { write: (t: string) => (text += t), isTTY });
    assert.match(text, /^The server does not start: 1 setting is wrong.\n/, JSON.stringify(env));
  }
});
