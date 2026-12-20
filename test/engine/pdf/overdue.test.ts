// Work of the Chromium engine that runs past its time: a browser start past startTimeoutMs fails
// with launch, and a job whose work goes on past the grace time after its signal makes the engine
// stuck and retires its browser, which closes once its other jobs ended. The engine takes the next
// job in a fresh browser, stuck() says so until the work ends, and close() returns.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Browser } from "playwright-core";
import { createChromiumEngine, JobTimeoutError } from "../../../src/engine/index.ts";
import type { Launch } from "../../../src/engine/pdf/chromium/launch.ts";
import { waitFor } from "../../wait.ts";
import { launchInto, rejectsWith, testEngine } from "./trap.ts";

const DOCUMENT = "<!doctype html><html lang=en><title>Report</title><h1>Report</h1>";
const isPdf = (pdf: Uint8Array) => Buffer.from(pdf.subarray(0, 5)).toString("latin1") === "%PDF-";

test("a start past its limit fails with launch, and the next job starts a fresh browser", async () => {
  const held = Promise.withResolvers<undefined>();
  const launched: Browser[] = [];
  let launches = 0;
  const launch: Launch = async (profile, options) => {
    launches += 1;
    if (launches === 1) await held.promise;
    return launchInto(undefined, launched)(profile, options);
  };
  // a clock far ahead after the failure, so the wait after a failed start is over
  let clock = 0;
  const engine = createChromiumEngine({ launch, startTimeoutMs: 3_000, now: () => clock });
  try {
    await rejectsWith(engine.print(DOCUMENT), "browser-launch");
    assert.equal(engine.stuck(), true, "the start goes on");
    clock = 120_000;
    assert.ok(isPdf(await engine.print(DOCUMENT)));
    assert.equal(launches, 2);
    // the late browser closes as soon as it has started
    held.resolve(undefined);
    await waitFor(
      "the late browser closed",
      () => !engine.stuck() && launched[1]?.isConnected() === false,
    );
    assert.equal(launched[0]?.isConnected(), true, "the fresh browser stays");
  } finally {
    await engine.close();
  }
});

test("a job ends after the grace time; its browser closes once its other jobs ended", async () => {
  const held = Promise.withResolvers<undefined>();
  // a second job in the same browser, which waits for its context until the first one gave up
  const other = Promise.withResolvers<undefined>();
  const launched: Browser[] = [];
  const real = launchInto(undefined, launched);
  // the first browser's contexts open only once the test lets them: the job's work goes on. The
  // trap is armed after the start, whose check of the sandbox opens a context of its own
  let waiting = false;
  let armed = false;
  const launch: Launch = async (profile, options) => {
    const context = await real(profile, options);
    const browser = launched.at(-1);
    if (launched.length === 1 && browser !== undefined) {
      const newContext = browser.newContext.bind(browser);
      let calls = 0;
      browser.newContext = async (contextOptions) => {
        if (!armed) return newContext(contextOptions);
        calls += 1;
        waiting = true;
        if (calls === 1) await held.promise;
        else await other.promise;
        return newContext(contextOptions);
      };
    }
    return context;
  };
  const engine = testEngine({ launch, graceMs: 100 });
  try {
    await engine.start();
    armed = true;
    const controller = new AbortController();
    const reason = new JobTimeoutError("print", 1);
    const job = engine.print(DOCUMENT, { signal: controller.signal });
    await waitFor("the job's work waiting for its context", () => waiting);
    const second = engine.print(DOCUMENT);
    controller.abort(reason);
    assert.equal(engine.stuck(), false, "within the grace time");
    await assert.rejects(job, (error) => error === reason);
    assert.equal(engine.stuck(), true, "stuck once the job gave up after the grace time");
    // the other job prints in the retired browser, which closes after it
    assert.equal(launched[0]?.isConnected(), true);
    other.resolve(undefined);
    assert.ok(isPdf(await second));
    await waitFor("the browser closed", () => launched[0]?.isConnected() === false);
    // the next job goes to a fresh browser while the stuck work goes on
    assert.ok(isPdf(await engine.print(DOCUMENT)));
    assert.equal(launched.length, 2);
    assert.equal(engine.stuck(), true);
    held.resolve(undefined);
    await waitFor("not stuck once the work ended", () => !engine.stuck());
  } finally {
    await engine.close();
  }
});

test("a stuck job alone in its browser closes that browser when it gives up", async () => {
  const held = Promise.withResolvers<undefined>();
  const launched: Browser[] = [];
  let waiting = false;
  // armed after the start, whose check of the sandbox opens a context of its own
  let armed = false;
  const real = launchInto(undefined, launched);
  const launch: Launch = async (profile, options) => {
    const context = await real(profile, options);
    const browser = launched.at(-1) as Browser;
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (contextOptions) => {
      if (!armed) return newContext(contextOptions);
      waiting = true;
      await held.promise;
      return newContext(contextOptions);
    };
    return context;
  };
  const engine = testEngine({ launch, graceMs: 100 });
  try {
    await engine.start();
    armed = true;
    const controller = new AbortController();
    const job = engine.print(DOCUMENT, { signal: controller.signal });
    await waitFor("the job's work waiting for its context", () => waiting);
    controller.abort(new JobTimeoutError("print", 1));
    await assert.rejects(job, JobTimeoutError);
    await waitFor("the browser closed", () => launched[0]?.isConnected() === false);
    assert.equal(engine.stuck(), true);
    held.resolve(undefined);
    await waitFor("not stuck once the work ended", () => !engine.stuck());
  } finally {
    await engine.close();
  }
});

test("close returns after its wait when a browser does not close", async () => {
  const launched: Browser[] = [];
  const engine = testEngine({
    launch: launchInto(undefined, launched),
    closeWaitMs: 100,
  });
  await engine.start();
  const browser = launched[0] as Browser;
  const close = browser.close.bind(browser);
  browser.close = () => new Promise(() => undefined);
  const begun = performance.now();
  await engine.close();
  assert.ok(performance.now() - begun < 1_000, "close returned");
  await close();
});

test("the start, grace and close limits are whole numbers of at least 1", () => {
  const wrong = [
    { startTimeoutMs: 0 },
    { startTimeoutMs: 1.5 },
    { graceMs: -1 },
    { closeWaitMs: 0 },
  ];
  for (const options of wrong) {
    assert.throws(() => createChromiumEngine(options), RangeError);
  }
});
