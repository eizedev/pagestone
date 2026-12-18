// Clean-up after a crash: a job whose page or browser crashes fails with "crash", its context is
// closed, the next job prints, and no temporary file of Chromium stays behind. The engine puts the
// browser's files into the system's temporary folder; this file gives that a folder of its own.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { createChromiumEngine, PdfEngineError, type PdfEngine } from "../../../src/engine/index.ts";
import { jobContexts, LARGE, launchInto, startTrap, until, type Trap } from "./trap.ts";

// before any browser starts: os.tmpdir() reads TMPDIR on every call
const temp = mkdtempSync(join(tmpdir(), "pagestone-clean-up-"));
process.env.TMPDIR = temp;

const SMALL = "<!doctype html><html lang=en><title>T</title><p>Report";

let trap: Trap;
let engine: PdfEngine;
const launched: Browser[] = [];

before(async () => {
  trap = await startTrap();
  engine = createChromiumEngine({ launch: launchInto(trap, launched) });
});
after(async () => {
  await engine.close();
  await trap.close();
  rmSync(temp, { recursive: true, force: true });
});

/** The page of the job that runs in `browser` now. */
const runningPage = (browser: Browser) => () =>
  browser.contexts().flatMap((context) => context.pages())[0];

const crashed = (error: unknown) => error instanceof PdfEngineError && error.code === "crash";

/** Ends every renderer process of `browser` at once, as the system's memory killer would. */
async function killRenderers(browser: Browser): Promise<void> {
  const session = await browser.newBrowserCDPSession();
  const { processInfo } = await session.send("SystemInfo.getProcessInfo");
  const renderers = processInfo.filter((info) => info.type === "renderer");
  assert.ok(renderers.length > 0);
  for (const { id } of renderers) process.kill(id, "SIGKILL");
}

/**
 * When to end the renderer in each round: as soon as the job has its page, while the document
 * loads, or while Chromium prints the loaded document, which LARGE keeps it doing for seconds.
 * Chromium may report a renderer that ends while it prints as a failed print before it reports the
 * crash. The delays after the load differ by round, so a slower or faster machine still has rounds
 * that end the renderer while it prints, not while the links are limited.
 */
const MOMENTS: Record<string, (page: Page, round: number) => Promise<void>> = {
  "while it loads": () => Promise.resolve(),
  "while it prints": async (page, round) => {
    // the load event of the job's document: the fresh page counts as loaded already, so
    // waitForLoadState would not wait; the document takes Chromium seconds to load
    await page.waitForEvent("load");
    await new Promise((resolve) => setTimeout(resolve, [300, 600, 1000][round]));
  },
};

for (const [moment, wait] of Object.entries(MOMENTS)) {
  test(`a page that crashes ${moment} fails its job, and the browser prints on`, async () => {
    await engine.start();
    const [browser] = launched;
    assert.ok(browser);
    // the browser's profile is in the test's folder, so the last test sees what stays behind
    assert.ok(readdirSync(temp).length > 0);
    for (let round = 0; round < 3; round += 1) {
      const job = engine.print(LARGE);
      await wait(await until(runningPage(browser), "the job's page"), round);
      await killRenderers(browser);
      await assert.rejects(job, crashed);
      assert.equal(jobContexts(browser).length, 0);
      await engine.print(SMALL);
    }
    assert.equal(launched.length, 1);
  });
}

test("a browser that crashes fails its job, and a fresh browser prints the next", async () => {
  const [browser] = launched;
  assert.ok(browser);
  const job = engine.print(LARGE);
  await until(runningPage(browser), "the job's page");
  const session = await browser.newBrowserCDPSession();
  void session.send("Browser.crash").catch(() => undefined);
  await assert.rejects(job, crashed);
  await engine.print(SMALL);
  assert.equal(launched.length, 2);
});

test("a job that fails closes its context", async () => {
  const browser = launched.at(-1);
  assert.ok(browser);
  await assert.rejects(
    engine.print('<meta http-equiv="refresh" content="0; url=https://example.invalid/">'),
  );
  assert.equal(jobContexts(browser).length, 0);
});

test("no temporary file stays behind", async () => {
  await engine.close();
  const left = await until(() => {
    const files = readdirSync(temp);
    return files.length === 0 ? files : undefined;
  }, "the temporary folder to be empty");
  assert.deepEqual(left, []);
});
