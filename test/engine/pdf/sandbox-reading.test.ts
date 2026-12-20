// The layers of a running browser's sandbox, read by the engine at each start: the value on this
// runner, a reading that hangs, and a reading that ends in unknown, which reaches the caller's
// warning once. The reading from given /proc files is in sandbox-layers.test.ts.
// first, so Playwright looks in the folder Pagestone chooses (decision 0007)
import "../../../src/engine/pdf/chromium/browsers-folder.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Browser } from "playwright-core";
import type { Launch } from "../../../src/engine/pdf/chromium/launch.ts";
import { waitFor } from "../../wait.ts";
import { launchInto, rejectsWith, testEngine } from "./trap.ts";

const DOCUMENT = "<!doctype html><html lang=en><title>Report</title><p>Text.";

test("the engine reads the layers of its running browser", async () => {
  const engine = testEngine();
  try {
    const layers = await engine.sandboxLayers();
    const expected: Partial<Record<NodeJS.Platform, string>> = {
      darwin: "seatbelt",
      win32: "windows",
      // CI's runners and the container allow user namespaces, and their kernels have seccomp-bpf
      linux: "namespaces+seccomp",
    };
    assert.equal(layers, expected[process.platform] ?? "unknown");
  } finally {
    await engine.close();
  }
});

test("a reading that hangs ends the start at its limit, and the engine is stuck until it ends", async () => {
  const held = Promise.withResolvers<undefined>();
  const launched: Browser[] = [];
  const real = launchInto(undefined, launched);
  // the browser starts, but the reading's context opens only once the test lets it
  const launch: Launch = async (profile, options) => {
    const context = await real(profile, options);
    const browser = launched.at(-1);
    if (browser !== undefined) {
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (contextOptions) => {
        await held.promise;
        return newContext(contextOptions);
      };
    }
    return context;
  };
  // room for a start on a loaded runner
  const engine = testEngine({ launch, startTimeoutMs: 10_000, graceMs: 100 });
  try {
    await rejectsWith(engine.start(), "browser-launch");
    assert.equal(engine.stuck(), true);
    held.resolve(undefined);
    await waitFor("not stuck once the reading ended", () => !engine.stuck());
  } finally {
    await engine.close();
  }
});

/**
 * A launcher into `launched` whose browsers tell the engine of no renderer, so the reading of their
 * layers is unknown.
 */
function launchWithoutRenderers(launched: Browser[]): Launch {
  const real = launchInto(undefined, launched);
  // Chromium names no renderer, so the reading is unknown
  return async (profile, options) => {
    const context = await real(profile, options);
    const browser = launched.at(-1);
    if (browser !== undefined) {
      const open = browser.newBrowserCDPSession.bind(browser);
      browser.newBrowserCDPSession = async () => {
        const session = await open();
        const send = session.send.bind(session);
        session.send = ((method: string, params?: object) =>
          method === "SystemInfo.getProcessInfo"
            ? Promise.resolve({ processInfo: [] })
            : send(method as never, params as never)) as typeof session.send;
        return session;
      };
    }
    return context;
  };
}

test(
  "layers that cannot be read reach onSandboxWarning once for each warning, for a caller without a ready line",
  // other systems report their own sandbox, which needs no warning
  { skip: process.platform !== "linux" && "the reading is Linux's" },
  async () => {
    const launched: Browser[] = [];
    const launch = launchWithoutRenderers(launched);
    const warnings: string[] = [];
    // one job per browser: the second job starts a fresh browser, whose same warning is not repeated
    const engine = testEngine({
      launch,
      jobsPerBrowser: 1,
      onSandboxWarning: (warning) => warnings.push(warning),
    });
    // a callback that throws, as a write to a closed pipe does, leaves the print alone
    const throwing = testEngine({
      launch,
      onSandboxWarning: () => {
        throw new Error("EPIPE");
      },
    });
    try {
      await engine.print(DOCUMENT);
      await engine.print(DOCUMENT);
      assert.equal(launched.length, 2);
      assert.equal(await engine.sandboxLayers(), "unknown");
      assert.equal(warnings.length, 1);
      assert.match(
        warnings[0] ?? "",
        /could not be read, so the sandbox level full could not check them/,
      );
      assert.equal(
        Buffer.from((await throwing.print(DOCUMENT)).subarray(0, 5)).toString(),
        "%PDF-",
      );
    } finally {
      await engine.close();
      await throwing.close();
    }
  },
);
