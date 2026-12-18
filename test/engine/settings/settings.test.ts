// The operator's settings: the table holds every limit renderPdf takes with the engine's
// defaults, whatever the check lets through the engine accepts, and a later source wins. Each
// source has its own file: environment, file and load (the configuration file on disk).
import assert from "node:assert/strict";
import { constants } from "node:buffer";
import { suite, test } from "node:test";
import { checkBlockLimits } from "../../../src/engine/blocks/limits.ts";
import { printBudget } from "../../../src/engine/budget.ts";
import {
  BLOCK_LIMITS,
  JOB_LIMITS,
  PRINT_BUDGET,
  REQUEST_BYTES,
} from "../../../src/engine/index.ts";
import { checkTimeout } from "../../../src/engine/job.ts";
import { builtinTemplates } from "../../../src/engine/templates/builtin.ts";
import { findTemplate } from "../../../src/engine/templates/catalogue.ts";
import { settingsFromEnvironment, settingsFromObject } from "../../../src/engine/settings/check.ts";
import {
  renderOptionsOf,
  settingsWith,
  SETTINGS,
  UNBOUNDED,
  variableOf,
} from "../../../src/engine/settings/settings.ts";
import { settingsOf } from "./helpers.ts";

/** Whether the engine takes `value` for the setting `key`, as renderPdf checks it. */
function engineAccepts(key: string, value: number): boolean {
  const [, group, name = ""] = key.split(".");
  try {
    if (group === "budget") printBudget({ [name]: value });
    else if (group === "block") checkBlockLimits({ [name]: value });
    else if (group === "jobTimeoutMs") checkTimeout(key, value);
    // requestBytes has no check in the engine: a body is bounded before it is read, and decoded
    // into one string, which the runtime holds only up to its longest
    else return Number.isSafeInteger(value) && value >= 1 && value <= constants.MAX_STRING_LENGTH;
    return true;
  } catch (error) {
    assert.ok(error instanceof RangeError);
    return false;
  }
}

suite("the table", () => {
  test("names each variable after its key, under PAGESTONE_LIMITS_", () => {
    assert.equal(variableOf("limits.requestBytes"), "PAGESTONE_LIMITS_REQUEST_BYTES");
    assert.throws(() => variableOf("branding.docsUrl"), RangeError);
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

  test("names why each range stops where it does; an unmeasured ceiling says so", () => {
    for (const { key, max, maxReason, ceilingKnown, default: value } of SETTINGS) {
      assert.equal(max === UNBOUNDED, maxReason === null, key);
      assert.ok(!ceilingKnown || maxReason !== null, key);
      assert.ok(value <= max, key);
    }
    const byKey = (key: string) => SETTINGS.find((each) => each.key === key);
    assert.equal(byKey("limits.requestBytes")?.max, constants.MAX_STRING_LENGTH);
    assert.equal(byKey("limits.requestBytes")?.ceilingKnown, false);
    assert.equal(byKey("limits.jobTimeoutMs")?.ceilingKnown, true);
  });

  test("the engine accepts every value the check lets through, and refuses those it refuses", () => {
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

suite("what renderPdf gets", () => {
  test("without any setting, the server renders with the engine's defaults", () => {
    assert.deepEqual(renderOptionsOf(settingsWith()), {
      timeoutMs: JOB_LIMITS.timeoutMs,
      budget: PRINT_BUDGET,
      blockLimits: {},
    });
    assert.equal(settingsWith().requestBytes, REQUEST_BYTES);
  });

  test("has a field for every setting outside a group, so none is left behind", () => {
    const top = SETTINGS.map(({ key }) => key.split(".")).filter((parts) => parts.length === 2);
    const settings = settingsWith() as unknown as Record<string, unknown>;
    for (const [, name = ""] of top) assert.equal(typeof settings[name], "number", name);
  });

  test("passes only the block limits the operator set, so a template's own still apply", () => {
    const set = settingsOf(settingsFromEnvironment({ PAGESTONE_LIMITS_BLOCK_TABLE_ROWS: "500" }));
    const { blockLimits } = renderOptionsOf(set);
    assert.deepEqual(blockLimits, { tableRows: 500 });
    // what templates/document.ts makes of report-landscape's own limit and the operator's
    const landscape = findTemplate(builtinTemplates(), "report-landscape");
    const merged = { ...landscape.blockLimits, ...checkBlockLimits(blockLimits) };
    assert.equal(merged.pivotValueColumns, 18);
    assert.equal(BLOCK_LIMITS.pivotValueColumns, 12);
  });
});

suite("the order of the sources", () => {
  test("a later layer wins over an earlier one and the defaults", () => {
    const first = settingsFromObject({ limits: { budget: { pages: 5, images: 3 } } }, "file");
    const second = settingsFromEnvironment({ PAGESTONE_LIMITS_BUDGET_PAGES: "7" });
    const { budget } = settingsOf(first, second);
    assert.deepEqual([budget.pages, budget.images, budget.charts], [7, 3, PRINT_BUDGET.charts]);
  });
});
