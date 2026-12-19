// The ceilings of the limits (settings/ceilings.ts): every limit has one at or above its default,
// and whatever the check lets through up to it, the engine accepts, as renderPdf checks it.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { checkBlockLimits } from "../../../src/engine/blocks/limits.ts";
import { printBudget } from "../../../src/engine/budget.ts";
import {
  CHART_LIMITS,
  DATA_LIMITS,
  DIAGRAM_LIMITS,
  REQUEST_DATA_LIMITS,
  TEXT_LIMITS,
} from "../../../src/engine/index.ts";
import { checkTimeout, MAX_TIMEOUT_MS } from "../../../src/engine/job.ts";
import { createChromiumEngine } from "../../../src/engine/pdf/chromium/engine.ts";
import { settingsFromEnvironment } from "../../../src/engine/settings/check.ts";
import { UNBOUNDED } from "../../../src/engine/settings/define.ts";
import { ceilingOf } from "../../../src/engine/settings/schema.ts";
import { SETTINGS, type IntegerSetting } from "../../../src/engine/settings/settings.ts";
import { limitsWith } from "../../../src/engine/util/limits.ts";

/** The limits of a render: every whole-number setting under `limits.`. */
const LIMITS = SETTINGS.filter(
  (setting): setting is IntegerSetting =>
    setting.kind === "integer" && setting.key.startsWith("limits."),
);

/** The tables of the limits of each step, which renderPdf checks with limitsWith. */
const STEPS: Readonly<Record<string, object>> = {
  data: DATA_LIMITS,
  text: TEXT_LIMITS,
  diagram: DIAGRAM_LIMITS,
  chart: CHART_LIMITS,
};

/** Whether the engine takes `value` for the setting `key`, as renderPdf checks it. */
function engineAccepts(key: string, value: number): boolean {
  const [, group = "", name = ""] = key.split(".");
  try {
    if (group === "budget") printBudget({ [name]: value });
    else if (group === "block") checkBlockLimits({ [name]: value });
    else if (group === "data" && name.startsWith("total")) {
      limitsWith(REQUEST_DATA_LIMITS, { [name.slice(5).toLowerCase()]: value });
    } else if (Object.hasOwn(STEPS, group)) {
      limitsWith(STEPS[group] as Record<string, number>, { [name]: value });
    } else if (group === "jobTimeoutMs") checkTimeout(key, value);
    else if (group === "browserStartMs") createChromiumEngine({ startTimeoutMs: value });
    // the server's own: 0 slots for as many as fit in the container, a wait list of 0 for none,
    // and a caller whose share of the wait list is at least one
    else if (group === "concurrency") return value >= (name === "waitPerCaller" ? 1 : 0);
    // requestBytes has no counterpart in the engine: a body is bounded before it is read, so the
    // setting's own range is all there is to hold it to
    else return Number.isSafeInteger(value) && value >= 1;
    return true;
  } catch (error) {
    assert.ok(error instanceof RangeError);
    return false;
  }
}

suite("the ceilings", () => {
  test("bound every limit, each at or above its default", () => {
    for (const setting of LIMITS) {
      assert.notEqual(setting.max, UNBOUNDED, setting.key);
      assert.ok(setting.default <= setting.max, setting.key);
      assert.match(ceilingOf(setting), /\w/, setting.key);
    }
    // a few from the measurement, and the one that follows another's
    const max = (key: string) => LIMITS.find((setting) => setting.key === key)?.max;
    assert.equal(max("limits.requestBytes"), 256 * 1024 * 1024);
    assert.equal(max("limits.budget.printedCells"), 60_000);
    assert.equal(max("limits.concurrency.slots"), 4);
    assert.equal(max("limits.concurrency.waitPerCaller"), max("limits.concurrency.waitList"));
    // the measured times stop below the longest timer Node.js keeps, which the engine refuses beyond
    const times = SETTINGS.filter(
      (setting): setting is IntegerSetting =>
        setting.kind === "integer" && setting.measured && setting.key.endsWith("Ms"),
    );
    assert.deepEqual(
      times.map(({ key }) => key),
      ["limits.jobTimeoutMs", "limits.browserStartMs", "limits.diagram.timeMs", "jobs.timeoutMs"],
    );
    for (const { key, max: top } of times) assert.ok(top <= MAX_TIMEOUT_MS, key);
  });

  test("the engine accepts every value the check lets through; the check refuses one above its ceiling", () => {
    for (const setting of LIMITS) {
      const edges = [setting.min - 1, setting.min, setting.max, setting.max + 1];
      for (const value of edges.filter(Number.isSafeInteger)) {
        const layer = settingsFromEnvironment({ [setting.variable]: String(value) });
        const passed = layer.problems.length === 0;
        assert.equal(
          passed,
          value <= setting.max && engineAccepts(setting.key, value),
          `${setting.key} = ${String(value)}`,
        );
        if (passed) assert.equal(layer.values[setting.key], value);
      }
    }
  });
});
