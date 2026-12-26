// The refusal of a browser whose command line has a switch that turns a part of its sandbox off.
// first, so Playwright looks in the folder Pagestone chooses (decision 0007)
import "../../../src/engine/pdf/chromium/browsers-folder.ts";
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import { PdfEngineError } from "../../../src/engine/index.ts";
import type { Launch } from "../../../src/engine/pdf/chromium/launch.ts";
import { launchInto, startTrap, testEngine, type Trap } from "./trap.ts";

let trap: Trap;
before(async () => {
  trap = await startTrap();
});
after(async () => {
  await trap.close();
});

/**
 * A launcher whose browser says it also runs with `added`. The switch is not really given: what is
 * tested is that the check refuses a command line that has it, not what Chromium does with it.
 */
const launchSaying =
  (added: string): Launch =>
  async (profile, options) => {
    const context = await launchInto(trap)(profile, options);
    const browser = context.browser();
    assert.ok(browser);
    const open = browser.newBrowserCDPSession.bind(browser);
    browser.newBrowserCDPSession = async () => {
      const session = await open();
      const send = session.send.bind(session);
      const given = await send("Browser.getBrowserCommandLine");
      // every other question gets Chromium's own answer: on Linux the engine also reads the layers
      session.send = ((method: string, params?: object) =>
        method === "Browser.getBrowserCommandLine"
          ? Promise.resolve({ arguments: [...given.arguments, added] })
          : send(method as never, params as never)) as typeof session.send;
      return session;
    };
    return context;
  };

suite("the check of the sandbox switches", () => {
  // written out, not taken from launch.ts, so that a switch missing there fails here
  for (const added of [
    "--no-sandbox",
    "--no-sandbox=1",
    "--single-process",
    "--no-zygote",
    "--disable-setuid-sandbox",
    "--disable-namespace-sandbox",
    "--disable-seccomp-filter-sandbox",
    "--disable-gpu-sandbox",
    "--in-process-gpu",
    "--renderer-cmd-prefix=nice",
    "--no-zygote-sandbox",
    "--disable-webnn-compiler-sandbox",
  ]) {
    test(`refuses a browser whose command line has ${added}`, async () => {
      const engine = testEngine({ launch: launchSaying(added) });
      const [name = added] = added.split("=", 1);
      try {
        await assert.rejects(
          engine.start(),
          // the message names the switch, so another refusal does not pass for this one
          (error) =>
            error instanceof PdfEngineError &&
            error.code === "browser-unsafe" &&
            error.message.includes(name),
        );
      } finally {
        await engine.close();
      }
    });
  }

  test("starts a browser with a switch that leaves the sandbox alone", async () => {
    const engine = testEngine({ launch: launchSaying("--mute-audio") });
    try {
      await engine.start();
    } finally {
      await engine.close();
    }
  });
});
