// The server's settings: the table holds every limit renderPdf takes with the engine's defaults,
// each source is checked on its own with every problem collected, and whatever the check lets
// through, the engine accepts.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { checkBlockLimits } from "../../src/engine/blocks/limits.ts";
import { printBudget } from "../../src/engine/budget.ts";
import { BLOCK_LIMITS, JOB_LIMITS, PRINT_BUDGET, REQUEST_BYTES } from "../../src/engine/index.ts";
import { checkTimeout } from "../../src/engine/job.ts";
import {
  resolveSettings,
  settingsFromEnvironment,
  settingsFromObject,
  settingsOrExit,
  SETTINGS_EXIT_CODE,
  type SettingsLayer,
} from "../../src/server/settings-check.ts";
import {
  renderOptionsOf,
  serverSettingsOf,
  SETTINGS,
  variableOf,
} from "../../src/server/settings.ts";

/** The settings of the layers, or a failed assertion with their problems. */
function settingsOf(...layers: SettingsLayer[]) {
  const resolved = resolveSettings(layers);
  assert.ok("settings" in resolved, JSON.stringify(resolved));
  return resolved.settings;
}

/** The problem lines of one layer, as the server writes them. */
const linesOf = (layer: SettingsLayer) =>
  layer.problems.map(({ source, message }) => `${source}: ${message}`);

suite("the table", () => {
  test("names each variable after its key, as the branding variables are named", () => {
    assert.equal(variableOf("branding.docsUrl"), "PAGESTONE_BRANDING_DOCS_URL");
    assert.equal(
      variableOf("limits.budget.totalImagePixels"),
      "PAGESTONE_LIMITS_BUDGET_TOTAL_IMAGE_PIXELS",
    );
  });

  test("holds every limit renderPdf takes, with the engine's default, once", () => {
    const expected = {
      "limits.requestBytes": REQUEST_BYTES,
      "limits.jobTimeoutMs": JOB_LIMITS.timeoutMs,
      ...Object.fromEntries(
        Object.entries(PRINT_BUDGET).map(([k, v]) => [`limits.budget.${k}`, v]),
      ),
      ...Object.fromEntries(Object.entries(BLOCK_LIMITS).map(([k, v]) => [`limits.block.${k}`, v])),
    };
    assert.deepEqual(Object.fromEntries(SETTINGS.map((s) => [s.key, s.default])), expected);
    assert.equal(new Set(SETTINGS.map((s) => s.variable)).size, SETTINGS.length);
  });

  test("without any setting, the server renders with the engine's defaults", () => {
    assert.deepEqual(renderOptionsOf(serverSettingsOf()), {
      timeoutMs: JOB_LIMITS.timeoutMs,
      budget: PRINT_BUDGET,
      blockLimits: BLOCK_LIMITS,
    });
    assert.equal(serverSettingsOf().requestBytes, REQUEST_BYTES);
  });

  test("the engine accepts every value the check lets through, and refuses those it refuses", () => {
    const engineAccepts = (key: string, value: number) => {
      const [, group, name = ""] = key.split(".");
      try {
        if (group === "budget") printBudget({ [name]: value });
        else if (group === "block") checkBlockLimits({ [name]: value });
        else if (group === "jobTimeoutMs") checkTimeout(key, value);
        else return Number.isSafeInteger(value) && value >= 1; // requestBytes: the server's own
        return true;
      } catch (error) {
        assert.ok(error instanceof RangeError);
        return false;
      }
    };
    for (const setting of SETTINGS) {
      const edges = [setting.min - 1, setting.min, setting.max, setting.max + 1];
      for (const value of edges.filter(Number.isSafeInteger)) {
        const layer = settingsFromEnvironment({ [setting.variable]: String(value) });
        const passed = layer.problems.length === 0;
        assert.equal(
          passed,
          engineAccepts(setting.key, value),
          `${setting.key} = ${String(value)}`,
        );
        if (passed) assert.equal(layer.values[setting.key], value);
      }
    }
  });
});

suite("the environment", () => {
  test("sets a limit; an empty variable counts as not set; spaces around are dropped", () => {
    const settings = settingsOf(
      settingsFromEnvironment({
        PAGESTONE_LIMITS_BUDGET_PAGES: " 250 ",
        PAGESTONE_LIMITS_BLOCK_TABLE_ROWS: "",
      }),
    );
    assert.equal(settings.budget.pages, 250);
    assert.equal(settings.blockLimits.tableRows, BLOCK_LIMITS.tableRows);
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
});

suite("a configuration file", () => {
  test("nests its keys as the settings' keys do; $schema is for editors", () => {
    const layer = settingsFromObject(
      { $schema: "x", limits: { requestBytes: 1024, budget: { pages: 5 }, block: {} } },
      "pagestone.json",
    );
    assert.deepEqual(layer, {
      values: { "limits.requestBytes": 1024, "limits.budget.pages": 5 },
      problems: [],
    });
  });

  test("lists every wrong key and value, each with the file and the key", () => {
    const layer = settingsFromObject(
      {
        limit: {},
        limits: {
          budget: { page: 1, pages: "200", images: 1.5, charts: -1 },
          block: 5,
        },
      },
      "pagestone.json",
    );
    assert.deepEqual(linesOf(layer), [
      "pagestone.json, limit: There is no such setting. Did you mean limits?",
      "pagestone.json, limits.budget.page: There is no such setting. Did you mean limits.budget.pages?",
      'pagestone.json, limits.budget.pages: "200" is not a whole number of at least 0.',
      "pagestone.json, limits.budget.images: 1.5 is not a whole number of at least 0.",
      "pagestone.json, limits.budget.charts: -1 is not a whole number of at least 0.",
      "pagestone.json, limits.block: 5 is not an object of settings.",
    ]);
    assert.deepEqual(layer.values, {});
  });

  test("a file that holds no object is one problem", () => {
    assert.deepEqual(linesOf(settingsFromObject([1], "pagestone.json")), [
      "pagestone.json: a list is not an object of settings.",
    ]);
  });

  test("a key such as __proto__ is an unknown setting, never an object's own", () => {
    const layer = settingsFromObject(JSON.parse('{"__proto__": {"pages": 1}}'), "pagestone.json");
    assert.deepEqual(linesOf(layer), ["pagestone.json, __proto__: There is no such setting."]);
  });
});

suite("the start", () => {
  test("a later layer wins over an earlier one and the defaults", () => {
    const first = settingsFromObject({ limits: { budget: { pages: 5, images: 3 } } }, "file");
    const second = settingsFromEnvironment({ PAGESTONE_LIMITS_BUDGET_PAGES: "7" });
    const { budget } = settingsOf(first, second);
    assert.deepEqual([budget.pages, budget.images, budget.charts], [7, 3, PRINT_BUDGET.charts]);
  });

  test("does not start on a wrong setting: every problem of every source, then exit 2", () => {
    let written = "";
    const stderr = { write: (text: string) => (written += text) };
    const result = settingsOrExit(
      [
        settingsFromObject({ limits: { budget: { page: 1 } } }, "pagestone.json"),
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
        "pagestone.json, limits.budget.page: There is no such setting. Did you mean limits.budget.pages?",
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
    assert.deepEqual(result, serverSettingsOf());
    assert.equal(written, "");
  });
});
