// The operator's settings: the table holds every limit renderPdf and the Chromium engine take with
// their defaults, whatever the check lets through the engine accepts, and a later source wins. Each
// source has its own file: environment, file and load (the configuration file on disk).
import assert from "node:assert/strict";
import { isAbsolute } from "node:path";
import { suite, test } from "node:test";
import { checkBlockLimits } from "../../../src/engine/blocks/limits.ts";
import { printBudget } from "../../../src/engine/budget.ts";
import {
  BLOCK_LIMITS,
  JOB_LIMITS,
  PRINT_BUDGET,
  REQUEST_BYTES,
} from "../../../src/engine/index.ts";
import { checkTimeout, MAX_TIMEOUT_MS } from "../../../src/engine/job.ts";
import { createChromiumEngine } from "../../../src/engine/pdf/chromium/engine.ts";
import { BROWSER_START_TIMEOUT_MS } from "../../../src/engine/pdf/chromium/start-limit.ts";
import { builtinTemplates } from "../../../src/engine/templates/builtin.ts";
import { findTemplate } from "../../../src/engine/templates/catalogue.ts";
import { settingsFromEnvironment, settingsFromObject } from "../../../src/engine/settings/check.ts";
import {
  renderOptionsOf,
  settingsWith,
  SETTINGS,
  UNBOUNDED,
  variableOf,
  type IntegerSetting,
} from "../../../src/engine/settings/settings.ts";
import { ceilingOf } from "../../../src/engine/settings/schema.ts";
import { settingsOf } from "./helpers.ts";

/** The limits of a render: every whole-number setting under `limits.`. */
const LIMITS = SETTINGS.filter(
  (setting): setting is IntegerSetting =>
    setting.kind === "integer" && setting.key.startsWith("limits."),
);

/** Whether the engine takes `value` for the setting `key`, as renderPdf checks it. */
function engineAccepts(key: string, value: number): boolean {
  const [, group, name = ""] = key.split(".");
  try {
    if (group === "budget") printBudget({ [name]: value });
    else if (group === "block") checkBlockLimits({ [name]: value });
    else if (group === "jobTimeoutMs") checkTimeout(key, value);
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

/** Each limit's key with its default: the engine's, the Chromium engine's start, and the server's concurrency. */
function everyLimit(): Record<string, number> {
  const under = (prefix: string, values: object) =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [`${prefix}.${k}`, v as number]));
  return {
    "limits.requestBytes": REQUEST_BYTES,
    "limits.jobTimeoutMs": JOB_LIMITS.timeoutMs,
    "limits.browserStartMs": BROWSER_START_TIMEOUT_MS,
    ...under("limits.budget", PRINT_BUDGET),
    ...under("limits.block", BLOCK_LIMITS),
    ...under("limits.concurrency", settingsWith().concurrency),
  };
}

suite("the table", () => {
  test("names each variable after its key, under the prefix of its group", () => {
    assert.equal(variableOf("limits.requestBytes"), "PAGESTONE_LIMITS_REQUEST_BYTES");
    assert.equal(
      variableOf("server.allowUnauthenticated"),
      "PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED",
    );
    assert.throws(() => variableOf("branding.docsUrl"), RangeError);
    assert.equal(
      variableOf("limits.budget.totalImagePixels"),
      "PAGESTONE_LIMITS_BUDGET_TOTAL_IMAGE_PIXELS",
    );
  });

  test("holds every limit renderPdf takes, with the engine's default, and the server's concurrency, once", () => {
    assert.deepEqual(Object.fromEntries(LIMITS.map((s) => [s.key, s.default])), everyLimit());
    // every variable is a setting's own; a setting only in the file has none
    assert.equal(new Set(SETTINGS.map((s) => s.variable ?? s.key)).size, SETTINGS.length);
  });

  test("bounds only the time limits, where the engine refuses more; no ceiling is measured", () => {
    const bounded = LIMITS.filter(({ max }) => max !== UNBOUNDED);
    assert.deepEqual(
      bounded.map(({ key, max }) => [key, max]),
      [
        ["limits.jobTimeoutMs", MAX_TIMEOUT_MS],
        ["limits.browserStartMs", MAX_TIMEOUT_MS],
      ],
    );
    for (const setting of LIMITS) assert.ok(setting.default <= setting.max, setting.key);
    assert.doesNotMatch(LIMITS.map((setting) => ceilingOf(setting)).join("\n"), /\d/);
  });

  test("the engine accepts every value the check lets through, and refuses those it refuses", () => {
    for (const setting of LIMITS) {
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
    const top = LIMITS.map(({ key }) => key.split(".")).filter((parts) => parts.length === 2);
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

/** The server's settings without a setting: on loopback at 8080, without sign-in or a public address. */
const SERVER_DEFAULTS = {
  port: 8080,
  host: "127.0.0.1",
  allowUnauthenticated: false,
  publicUrl: "",
  startPage: "on",
};

suite("the server's settings", () => {
  test("listen on loopback at port 8080 without sign-in by default", () => {
    assert.deepEqual(settingsWith().server, SERVER_DEFAULTS);
    assert.equal(settingsWith().auth.tokens, null);
  });

  test("an empty list of tokens is sign-in without a token, not the default", () => {
    const { auth } = settingsOf(settingsFromObject({ auth: { tokens: [] } }, "file"));
    assert.deepEqual(auth.tokens, []);
  });

  test("take a port, a host and true or false, from a variable or the file", () => {
    const env = settingsFromEnvironment({
      PAGESTONE_SERVER_PORT: "9000",
      PAGESTONE_SERVER_HOST: "::",
      PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED: "true",
    });
    assert.deepEqual(settingsOf(env).server, {
      ...SERVER_DEFAULTS,
      port: 9000,
      host: "::",
      allowUnauthenticated: true,
    });
    const file = settingsFromObject(
      { server: { host: "reports.internal", allowUnauthenticated: false } },
      "config.json",
    );
    assert.deepEqual(settingsOf(file).server.host, "reports.internal");
  });

  test("refuse a port out of range, a host that is none, and a yes or no in other words", () => {
    const env = settingsFromEnvironment({
      PAGESTONE_SERVER_PORT: "65536",
      PAGESTONE_SERVER_HOST: "http://example",
      PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED: "yes",
    });
    assert.deepEqual(
      env.problems.map(({ message }) => message),
      [
        '"65536" is more than 65535, the most it can be.',
        '"http://example" is not an IP address or a host name.',
        '"yes" is not true or false.',
      ],
    );
    const file = settingsFromObject({ server: { port: "80", allowUnauthenticated: "true" } }, "c");
    assert.equal(file.problems.length, 2);
  });
});

suite("the jobs' settings", () => {
  test("take an absolute folder and the limits, and refuse a folder that is not one", () => {
    const dir = isAbsolute("/srv/jobs") ? "/srv/jobs" : "C:\\jobs";
    const env = settingsFromEnvironment({
      PAGESTONE_JOBS_DIR: dir,
      PAGESTONE_JOBS_TTL_MS: "1000",
      PAGESTONE_JOBS_MAX_PER_OWNER: "3",
    });
    assert.deepEqual(env.problems, []);
    const { jobs } = settingsOf(env);
    assert.equal(jobs.dir, dir);
    assert.equal(jobs.ttlMs, 1000);
    assert.equal(jobs.maxPerOwner, 3);
    assert.equal(jobs.timeoutMs, 300_000);
    assert.equal(settingsOf(settingsFromObject({}, "c")).jobs.dir, "");
    const wrong = settingsFromObject({ jobs: { dir: "jobs" } }, "c");
    assert.deepEqual(
      wrong.problems.map(({ message }) => message),
      ['"jobs" is not the absolute path of a folder.'],
    );
    const control = settingsFromEnvironment({ PAGESTONE_JOBS_DIR: `${dir}\u0007x` });
    assert.equal(control.problems.length, 1);
  });
});

suite("the log's settings", () => {
  test("log every request at info, in the format auto picks, with the address, by default", () => {
    assert.deepEqual(settingsWith().log, { level: "info", format: "auto", address: "on" });
  });

  test("take one of their words, from a variable or the file", () => {
    const env = settingsFromEnvironment({
      PAGESTONE_LOG_LEVEL: "warn",
      PAGESTONE_LOG_FORMAT: "json",
      PAGESTONE_LOG_ADDRESS: "off",
    });
    assert.deepEqual(settingsOf(env).log, { level: "warn", format: "json", address: "off" });
    const file = settingsFromObject({ log: { level: "off" } }, "config.json");
    assert.deepEqual(settingsOf(file).log, { level: "off", format: "auto", address: "on" });
  });

  test("refuse any other word, its case too, and a value that is no text", () => {
    const env = settingsFromEnvironment({
      PAGESTONE_LOG_LEVEL: "verbose",
      PAGESTONE_LOG_FORMAT: "JSON",
      PAGESTONE_LOG_ADRESS: "off",
    });
    assert.deepEqual(
      env.problems.map(({ source, message }) => `${source}: ${message}`),
      [
        'PAGESTONE_LOG_LEVEL: "verbose" is not one of debug, info, warn, error, off.',
        'PAGESTONE_LOG_FORMAT: "JSON" is not one of auto, text, json.',
        "PAGESTONE_LOG_ADRESS: There is no such setting. Did you mean PAGESTONE_LOG_ADDRESS?",
      ],
    );
    const file = settingsFromObject({ log: { address: true } }, "c");
    assert.deepEqual(file.problems, [
      { source: "c, log.address", message: "true is not one of on, off." },
    ]);
  });
});

suite("the public address", () => {
  test("take the public address, and refuse one with a path, a query, a user or another scheme", () => {
    const given = (publicUrl: string) =>
      settingsFromEnvironment({ PAGESTONE_SERVER_PUBLIC_URL: publicUrl });
    for (const url of ["https://reports.example.com", "http://10.0.0.5:8080/"]) {
      assert.deepEqual(given(url).problems, [], url);
      assert.equal(settingsOf(given(url)).server.publicUrl, url);
    }
    for (const url of [
      "http://10.0.0.5:8080/pagestone/",
      "https://a.example/?x=1",
      "https://user@a.example",
      "ftp://a.example",
      "a.example",
    ]) {
      assert.deepEqual(
        given(url).problems.map(({ message }) => message),
        [`"${url}" is not an http or https address without a user, path, query or fragment.`],
        url,
      );
    }
  });
});
