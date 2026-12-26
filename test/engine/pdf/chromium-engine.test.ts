// The Chromium engine's life: one shared browser, a fresh one after a number of jobs, the check
// that refuses a browser without its sandbox or with a background service on, and close.
// first, so Playwright looks in the folder Pagestone chooses (decision 0007)
import "../../../src/engine/pdf/chromium/browsers-folder.ts";
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type LaunchOptions } from "playwright-core";
import { createChromiumEngine, PdfEngineError } from "../../../src/engine/index.ts";
import { FIRST_WAIT_MS, LONGEST_WAIT_MS } from "../../../src/engine/pdf/chromium/start-failures.ts";
import {
  BACKGROUND_SERVICES_OFF,
  commandLine,
  WAYS_OUT_CLOSED,
  type Launch,
} from "../../../src/engine/pdf/chromium/launch.ts";
import { jobContexts, launchInto, rejectsWith, startTrap, testEngine, type Trap } from "./trap.ts";

const DOCUMENT = "<!doctype html><html lang=en><title>Report</title><h1>Report</h1><p>Text.";

const isPdf = (pdf: Uint8Array) => Buffer.from(pdf.subarray(0, 5)).toString("latin1") === "%PDF-";

let trap: Trap;
before(async () => {
  trap = await startTrap();
});
after(async () => {
  await trap.close();
});

suite("one shared browser", () => {
  test("prints a PDF, and parallel jobs share one browser", async () => {
    const launched: Browser[] = [];
    const engine = testEngine({ launch: launchInto(trap, launched) });
    try {
      const pdfs = await Promise.all([1, 2, 3, 4].map(() => engine.print(DOCUMENT)));
      assert.ok(pdfs.every(isPdf));
      assert.equal(launched.length, 1);
      // every job closed its context
      assert.deepEqual(
        launched.map((browser) => jobContexts(browser).length),
        [0],
      );
    } finally {
      await engine.close();
    }
    assert.equal(launched[0]?.isConnected(), false);
  });

  test("a fresh browser takes over after jobsPerBrowser jobs, and the old one closes", async () => {
    const launched: Browser[] = [];
    const engine = testEngine({ jobsPerBrowser: 2, launch: launchInto(trap, launched) });
    try {
      for (let job = 0; job < 5; job += 1) await engine.print(DOCUMENT);
      assert.equal(launched.length, 3);
      // the old browsers close when their last job has ended, without the engine waiting
      for (
        let tries = 0;
        tries < 100 && launched.filter((b) => b.isConnected()).length > 1;
        tries += 1
      ) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.deepEqual(
        launched.map((browser) => browser.isConnected()),
        [false, false, true],
      );
    } finally {
      await engine.close();
    }
  });

  test("jobsPerBrowser must be a whole number of at least 1", () => {
    for (const jobsPerBrowser of [0, -1, 1.5, Number.NaN]) {
      assert.throws(() => createChromiumEngine({ jobsPerBrowser }), RangeError);
    }
  });
});

suite("close", () => {
  test("close fails a running job with closed", async () => {
    const launched: Browser[] = [];
    const watched = testEngine({ launch: launchInto(trap, launched) });
    await watched.start();
    const job = rejectsWith(watched.print(DOCUMENT.repeat(20_000)), "print-closed");
    // close while the job's page exists
    while (launched[0]?.contexts().every((context) => context.pages().length === 0) ?? true) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    await watched.close();
    await job;
  });

  test("a closed engine prints nothing", async () => {
    const engine = testEngine({ launch: launchInto(trap) });
    await engine.start();
    await engine.close();
    await rejectsWith(engine.print(DOCUMENT), "print-closed");
  });
});

/**
 * Starts an engine whose launcher changes the engine's options, and checks that the engine refuses
 * the browser and closes it, and that ten more jobs, also an hour later, fail with the same error
 * without starting another browser.
 */
async function refusesLaunch(change: (options: LaunchOptions) => LaunchOptions): Promise<void> {
  const launched: Browser[] = [];
  let now = 0;
  const engine = testEngine({
    launch: (profile, options) => launchInto(trap, launched)(profile, change(options)),
    now: () => now,
  });
  await rejectsWith(engine.start(), "browser-unsafe");
  for (let job = 0; job < 10; job += 1) {
    now += 6 * 60_000;
    await rejectsWith(engine.print(DOCUMENT), "browser-unsafe");
  }
  assert.equal(launched.length, 1);
  assert.equal(launched[0]?.isConnected(), false);
  await engine.close();
}

/**
 * A launcher whose browser says it also runs with `added`. Chromium itself ends at once with some of
 * the switches on Linux, so none of them really runs here: what is tested is that the check refuses
 * a command line that has one.
 */
const launchSaying =
  (added: string): Launch =>
  async (profile, options) => {
    const context = await launchInto(trap)(profile, options);
    const browser = context.browser();
    assert.ok(browser);
    const newSession = browser.newBrowserCDPSession.bind(browser);
    browser.newBrowserCDPSession = async () => {
      const session = await newSession();
      const given = await session.send("Browser.getBrowserCommandLine");
      const answer = { arguments: [...given.arguments, added] };
      session.send = (() => Promise.resolve(answer)) as typeof session.send;
      return session;
    };
    return context;
  };

suite("the check at start", () => {
  test("the running browser has its sandbox on and every background service off", async () => {
    const launched: Browser[] = [];
    const engine = testEngine({ launch: launchInto(trap, launched) });
    try {
      await engine.start();
      const [browser] = launched;
      assert.ok(browser);
      const args = await commandLine(browser);
      assert.ok(!args.includes("--no-sandbox"));
      for (const arg of BACKGROUND_SERVICES_OFF) assert.ok(args.includes(arg), arg);
      for (const arg of WAYS_OUT_CLOSED) assert.ok(args.includes(arg), arg);
      // text at its font's widths on Linux too (text-width.test.ts)
      assert.ok(args.includes("--font-render-hinting=none"));
    } finally {
      await engine.close();
    }
  });

  test("refuses to start a browser without its sandbox, and closes it", async () => {
    await refusesLaunch((options) => ({ ...options, chromiumSandbox: false }));
  });

  test("refuses each switch that turns a part of the sandbox off, also with a value", async () => {
    for (const added of [
      "--no-sandbox",
      "--no-sandbox=1",
      "--single-process",
      "--no-zygote",
      "--disable-setuid-sandbox",
      "--disable-namespace-sandbox",
      "--disable-seccomp-filter-sandbox",
      "--disable-gpu-sandbox",
    ]) {
      const engine = testEngine({ launch: launchSaying(added) });
      try {
        await assert.rejects(
          engine.start(),
          // the message names the switch, so another refusal does not pass for this one
          (error) =>
            error instanceof PdfEngineError &&
            error.code === "browser-unsafe" &&
            error.message.includes(added.split("=", 1)[0] ?? added),
          added,
        );
      } finally {
        await engine.close();
      }
    }
    // the control: a switch that turns nothing off starts
    const engine = testEngine({ launch: launchSaying("--mute-audio") });
    await engine.start();
    await engine.close();
  });

  test("refuses a browser that lacks a switch for a background service", async () => {
    await refusesLaunch((options) => ({
      ...options,
      args: options.args?.filter((arg) => arg !== "--disable-component-update") ?? [],
      ignoreDefaultArgs: ["--disable-component-update"],
    }));
  });

  test("refuses a browser that opens WebRTC's UDP again with a later value", async () => {
    await refusesLaunch((options) => ({
      ...options,
      args: [...(options.args ?? []), "--force-webrtc-ip-handling-policy=default"],
    }));
  });

  test("a browser that does not start is an error, never a download", async () => {
    const missing = (profile: string, options: LaunchOptions) =>
      chromium.launchPersistentContext(profile, {
        ...options,
        executablePath: join(tmpdir(), "no-chromium-here"),
      });
    const engine = createChromiumEngine({ launch: missing });
    await rejectsWith(engine.start(), "browser-launch");
    await engine.close();
  });
});

/**
 * An engine whose launcher always fails with `message`, how often it was called, and its clock.
 */
function brokenEngine(message = "no browser here") {
  const state = { launches: 0, now: 0 };
  const engine = createChromiumEngine({
    launch: () => {
      state.launches += 1;
      return Promise.reject(new Error(message));
    },
    now: () => state.now,
  });
  return { engine, state };
}

suite("a browser that does not start", () => {
  test("ten jobs start it once, and fail at once with the same error", async () => {
    const { engine, state } = brokenEngine();
    const errors: unknown[] = [];
    for (let job = 0; job < 10; job += 1) {
      await rejectsWith(
        engine.print(DOCUMENT).catch((error: unknown) => {
          errors.push(error);
          throw error;
        }),
        "browser-launch",
      );
    }
    assert.equal(state.launches, 1);
    assert.equal(new Set(errors).size, 1);
    await engine.close();
  });

  test("jobs that start together share one start, and an aborted job keeps its reason", async () => {
    const { engine, state } = brokenEngine();
    const results = await Promise.allSettled([engine.print(DOCUMENT), engine.print(DOCUMENT)]);
    assert.equal(state.launches, 1);
    assert.equal(
      new Set(results.map((result): unknown => result.status === "rejected" && result.reason)).size,
      1,
    );
    const reason = new Error("the job's own reason");
    await assert.rejects(
      engine.print(DOCUMENT, { signal: AbortSignal.abort(reason) }),
      (error) => error === reason,
    );
    await engine.close();
  });
});

suite("the wait after a failed start", () => {
  test("the wait doubles with each failure in a row, up to a minute", async () => {
    const { engine, state } = brokenEngine();
    const waits: number[] = [];
    let since = 0;
    for (let failure = 0; failure < 9; failure += 1) {
      await rejectsWith(engine.print(DOCUMENT), "browser-launch");
      // the job a millisecond before the wait ends fails without a start
      const launches = state.launches;
      const wait = Math.min(FIRST_WAIT_MS * 2 ** failure, LONGEST_WAIT_MS);
      state.now = since + wait - 1;
      await rejectsWith(engine.print(DOCUMENT), "browser-launch");
      assert.equal(state.launches, launches);
      state.now = since + wait;
      since = state.now;
      waits.push(wait);
    }
    assert.equal(state.launches, 9);
    assert.equal(waits.at(-1), LONGEST_WAIT_MS);
    await engine.close();
  });

  test("a missing sandbox waits as long, and is not refused for good", async () => {
    const { engine, state } = brokenEngine("Chromium sandboxing failed!");
    await rejectsWith(engine.print(DOCUMENT), "browser-sandbox");
    await rejectsWith(engine.print(DOCUMENT), "browser-sandbox");
    assert.equal(state.launches, 1);
    // unlike unsafe, the next start comes once the wait is over
    state.now = FIRST_WAIT_MS;
    await rejectsWith(engine.print(DOCUMENT), "browser-sandbox");
    assert.equal(state.launches, 2);
    await engine.close();
  });

  test("a browser that starts again ends the wait", async () => {
    let broken = true;
    let now = 0;
    const engine = testEngine({
      launch: (profile, options) =>
        broken ? Promise.reject(new Error("no browser")) : launchInto(trap)(profile, options),
      now: () => now,
    });
    await rejectsWith(engine.print(DOCUMENT), "browser-launch");
    broken = false;
    now += FIRST_WAIT_MS;
    assert.ok(isPdf(await engine.print(DOCUMENT)));
    await engine.close();
  });
});

test("the engine itself asks for shared memory in /tmp, not in a container's small /dev/shm", async () => {
  // asked for by the engine, not only by Playwright's defaults (launch.ts)
  const asked: LaunchOptions[] = [];
  const engine = testEngine({
    launch: (profile, options) => {
      asked.push(options);
      return launchInto(trap)(profile, options);
    },
  });
  try {
    await engine.start();
    assert.ok(asked.length > 0);
    for (const options of asked) assert.ok(options.args?.includes("--disable-dev-shm-usage"));
  } finally {
    await engine.close();
  }
});
