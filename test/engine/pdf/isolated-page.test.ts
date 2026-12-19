// The isolated page every job runs in, by its parts: the watch for navigations, and how a failed
// step becomes the job's error. The layers of the print page are tested in print-page.test.ts
// and print-layers.test.ts.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import type { Browser } from "playwright-core";
import {
  inIsolatedPage,
  StepFailed,
  watch,
} from "../../../src/engine/pdf/chromium/isolated-page.ts";
import { rejectsWith, startTrap, trappedBrowser, type Trap } from "./trap.ts";

let trap: Trap;
let browser: Browser;

before(async () => {
  trap = await startTrap();
  browser = await trappedBrowser(trap);
});
after(async () => {
  await browser.close();
  await trap.close();
});

suite("the navigation watch alone", () => {
  test("the watch sees a navigation of the main frame, not of a frame inside it", async () => {
    const plain = await browser.newPage();
    const seen = watch(plain);
    await plain.setContent(`<iframe srcdoc="x"></iframe>`);
    const inner = plain.frames()[1];
    assert.ok(inner);
    await inner.goto(`${trap.origin}/inner`);
    assert.equal(seen.left, undefined);
    await plain.goto(`${trap.origin}/away`);
    assert.notEqual(seen.left, undefined);
    await plain.close();
  });
});

suite("a failed step", () => {
  // Chromium may answer a print whose renderer ended with "Printing failed" before it reports the crash
  test("is a crash", async () => {
    const failed = inIsolatedPage(browser, {}, "printing", () => {
      throw new StepFailed(new Error("Protocol error (Page.printToPDF): Printing failed"));
    });
    await rejectsWith(failed, "print-crash");
  });

  test("is a navigation when the page left", async () => {
    const failed = inIsolatedPage(browser, {}, "printing", async (plain) => {
      await plain.goto("data:text/html,away");
      throw new StepFailed(new Error("failed"));
    });
    await rejectsWith(failed, "print-navigation");
  });
});
