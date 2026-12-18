// The Chromium engine and a job that ended (job.ts): a signal that aborted already starts no
// browser, a job aborted while the browser starts stops waiting, and its reason stays when the
// engine closes at the same time. Chromium starts with the engine's own start limit.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import type { Browser, LaunchOptions } from "playwright-core";
import { createChromiumEngine, JobTimeoutError } from "../../src/engine/index.ts";
import type { Launch } from "../../src/engine/pdf/chromium/launch.ts";
import { BROWSER_START_TIMEOUT_MS } from "../../src/engine/pdf/chromium/start-limit.ts";
import { waitFor } from "../wait.ts";
import { jobContexts, LARGE, launchInto, testEngine } from "./pdf/trap.ts";

/** An engine whose browser starts only when `release` is called, and how often it started. */
function heldEngine() {
  const { promise: held, resolve: release } = Promise.withResolvers<undefined>();
  const browsers: Browser[] = [];
  const launch: Launch = async (profile, options) => {
    await held;
    return launchInto(undefined, browsers)(profile, options);
  };
  return {
    engine: testEngine({ launch }),
    browsers,
    release: () => {
      release(undefined);
    },
  };
}

suite("an engine and a job that ended", () => {
  test("Chromium starts with the engine's start limit, not Playwright's 180 s", async () => {
    const asked: LaunchOptions[] = [];
    const launch: Launch = (profile, options) => {
      asked.push(options);
      return launchInto()(profile, options);
    };
    for (const options of [{ launch }, { launch, startTimeoutMs: 12_345 }]) {
      const starting = createChromiumEngine(options);
      await starting.start();
      await starting.close();
    }
    assert.deepEqual(
      asked.map(({ timeout }) => timeout),
      [BROWSER_START_TIMEOUT_MS, 12_345],
    );
  });

  test("a signal that aborted already starts no browser", async () => {
    const { engine: idle, browsers, release } = heldEngine();
    release();
    const reason = new JobTimeoutError("print", 1);
    await assert.rejects(idle.print(LARGE, { signal: AbortSignal.abort(reason) }), (error) => {
      assert.equal(error, reason);
      return true;
    });
    await idle.close();
    assert.equal(browsers.length, 0);
  });

  test("a job aborted while the browser starts stops waiting; the browser closes with the engine", async () => {
    const { engine: starting, browsers, release } = heldEngine();
    const controller = new AbortController();
    const job = starting.print(LARGE, { signal: controller.signal });
    controller.abort(new JobTimeoutError("print", 1));
    await assert.rejects(job, JobTimeoutError);
    release();
    await starting.close();
    assert.ok(browsers.every((started) => !started.isConnected()));
  });

  test("an aborted job keeps its reason when the engine closes at the same time", async () => {
    const { engine: closing, browsers, release } = heldEngine();
    release();
    const controller = new AbortController();
    const job = closing.print(LARGE, { signal: controller.signal });
    await waitFor("the print page", () => browsers[0] && jobContexts(browsers[0])[0]?.pages()[0]);
    controller.abort(new JobTimeoutError("print", 1));
    const closed = closing.close();
    await assert.rejects(job, JobTimeoutError);
    await closed;
  });
});
