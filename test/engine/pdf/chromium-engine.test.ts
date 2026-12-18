// The Chromium engine's life: one shared browser, a fresh one after a number of jobs, the check
// that refuses a browser without its sandbox or with a background service on, and close.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type LaunchOptions } from "playwright-core";
import { createChromiumEngine, describeError } from "../../../src/engine/index.ts";
import {
  BACKGROUND_SERVICES_OFF,
  commandLine,
  WAYS_OUT_CLOSED,
} from "../../../src/engine/pdf/chromium/launch.ts";
import { launchInto, rejectsWith, startTrap, type Trap } from "./trap.ts";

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
    const engine = createChromiumEngine({ launch: launchInto(trap, launched) });
    try {
      const pdfs = await Promise.all([1, 2, 3, 4].map(() => engine.print(DOCUMENT)));
      assert.ok(pdfs.every(isPdf));
      assert.equal(launched.length, 1);
      // every job closed its context
      assert.deepEqual(
        launched.map((browser) => browser.contexts().length),
        [0],
      );
    } finally {
      await engine.close();
    }
    assert.equal(launched[0]?.isConnected(), false);
  });

  test("a fresh browser takes over after jobsPerBrowser jobs, and the old one closes", async () => {
    const launched: Browser[] = [];
    const engine = createChromiumEngine({ jobsPerBrowser: 2, launch: launchInto(trap, launched) });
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
    const watched = createChromiumEngine({ launch: launchInto(trap, launched) });
    await watched.start();
    const job = rejectsWith(watched.print(DOCUMENT.repeat(20_000)), "closed");
    // close while the job's page exists
    while (launched[0]?.contexts().every((context) => context.pages().length === 0) ?? true) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    await watched.close();
    await job;
  });

  test("a closed engine prints nothing", async () => {
    const engine = createChromiumEngine({ launch: launchInto(trap) });
    await engine.start();
    await engine.close();
    await rejectsWith(engine.print(DOCUMENT), "closed");
  });
});

/**
 * Starts an engine whose launcher changes the engine's options, and checks that the engine refuses
 * the browser for every job and closes it.
 */
async function refusesLaunch(change: (options: LaunchOptions) => LaunchOptions): Promise<void> {
  const launched: Browser[] = [];
  const engine = createChromiumEngine({
    launch: (options) => launchInto(trap, launched)(change(options)),
  });
  await rejectsWith(engine.start(), "unsafe");
  await rejectsWith(engine.print(DOCUMENT), "unsafe");
  assert.ok(launched.length > 0 && launched.every((browser) => !browser.isConnected()));
  await engine.close();
}

suite("the check at start", () => {
  test("the running browser has its sandbox on and every background service off", async () => {
    const launched: Browser[] = [];
    const engine = createChromiumEngine({ launch: launchInto(trap, launched) });
    try {
      await engine.start();
      const [browser] = launched;
      assert.ok(browser);
      const args = await commandLine(browser);
      assert.ok(!args.includes("--no-sandbox"));
      for (const arg of BACKGROUND_SERVICES_OFF) assert.ok(args.includes(arg), arg);
      for (const arg of WAYS_OUT_CLOSED) assert.ok(args.includes(arg), arg);
    } finally {
      await engine.close();
    }
  });

  test("refuses to start a browser without its sandbox, and closes it", async () => {
    await refusesLaunch((options) => ({ ...options, chromiumSandbox: false }));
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
    const missing = (options: LaunchOptions) =>
      chromium.launch({ ...options, executablePath: join(tmpdir(), "no-chromium-here") });
    const engine = createChromiumEngine({ launch: missing });
    await rejectsWith(engine.start(), "launch");
    await engine.close();
  });
});

suite("a host that does not allow the sandbox", () => {
  let folder: string;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), "pagestone-no-sandbox-"));
  });
  after(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  /**
   * An engine whose browser is a script that writes `log` to standard error and ends, as Chromium
   * does without its sandbox, so the error comes from Playwright's own launch.
   */
  function engineWithLog(log: string) {
    const executablePath = join(folder, `chromium-${String(Math.random()).slice(2)}`);
    writeFileSync(executablePath, `#!/bin/sh\necho ${JSON.stringify(log)} >&2\nexit 1\n`);
    chmodSync(executablePath, 0o755);
    return createChromiumEngine({
      launch: (options) => chromium.launch({ ...options, executablePath }),
    });
  }

  test("fails with sandbox, links the sandbox section and gives no install hint", async () => {
    const engine = engineWithLog(
      "[FATAL:zygote_host_impl_linux.cc(132)] No usable sandbox! See the sandbox notes.",
    );
    const error = await engine.start().then(
      () => assert.fail("the browser started"),
      (reason: unknown) => reason,
    );
    await engine.close();
    // the control: Playwright replaced Chromium's log with its own words
    assert.match(String((error as Error).cause), /Chromium sandboxing failed!/);
    const problem = describeError(error);
    assert.equal(problem?.code, "sandbox");
    assert.equal(problem.cause, "engine");
    assert.match(problem.docs ?? "", /\/concepts\/printing\/#the-sandbox$/);
    assert.match(problem.message, /user namespaces/);
    assert.doesNotMatch(problem.message, /install-browser/);
  });

  test("any other failure to start stays launch", async () => {
    const engine = engineWithLog("[FATAL:gpu_init.cc(1)] Something else went wrong.");
    await rejectsWith(engine.start(), "launch");
    await engine.close();
  });
});
