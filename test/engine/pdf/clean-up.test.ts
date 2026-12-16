// Clean-up after a crash: a job whose page or browser crashes fails with "crash", its context is
// closed, the next job prints, and no temporary file of Chromium stays behind. Playwright puts the
// browser's profile into the system's temporary folder; this file gives it a folder of its own.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { Browser } from "playwright-core";
import { createChromiumEngine, PdfEngineError, type PdfEngine } from "../../../src/engine/index.ts";
import { launchInto, startTrap, type Trap } from "./trap.ts";

// before any browser starts: os.tmpdir() reads TMPDIR on every call
const temp = mkdtempSync(join(tmpdir(), "pagestone-clean-up-"));
process.env.TMPDIR = temp;

const SMALL = "<!doctype html><html lang=en><title>T</title><p>Report";
// long enough that the test can crash it while it prints
const LARGE = `<!doctype html><html lang=en><title>T</title><table>${"<tr><td>row</td><td>value</td></tr>".repeat(40_000)}</table>`;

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

async function until<T>(find: () => T | undefined, what: string): Promise<T> {
  for (let tries = 0; tries < 400; tries += 1) {
    const found = find();
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`waited in vain for ${what}`);
}

/** The page of the job that runs in `browser` now. */
const runningPage = (browser: Browser) => () =>
  browser.contexts().flatMap((context) => context.pages())[0];

const crashed = (error: unknown) => error instanceof PdfEngineError && error.code === "crash";

test("a page that crashes fails its job, and the browser prints on", async () => {
  await engine.start();
  const [browser] = launched;
  assert.ok(browser);
  // the browser's profile is in the test's folder, so the last test sees what stays behind
  assert.ok(readdirSync(temp).length > 0);
  const job = engine.print(LARGE);
  await until(runningPage(browser), "the job's page");
  // as the system's memory killer would: the job's renderer process ends at once
  const session = await browser.newBrowserCDPSession();
  const { processInfo } = await session.send("SystemInfo.getProcessInfo");
  const renderers = processInfo.filter((info) => info.type === "renderer");
  assert.ok(renderers.length > 0);
  for (const { id } of renderers) process.kill(id, "SIGKILL");
  await assert.rejects(job, crashed);
  assert.equal(browser.contexts().length, 0);
  await engine.print(SMALL);
  assert.equal(launched.length, 1);
});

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
  assert.equal(browser.contexts().length, 0);
});

test("no temporary file stays behind", async () => {
  await engine.close();
  const left = await until(() => {
    const files = readdirSync(temp);
    return files.length === 0 ? files : undefined;
  }, "the temporary folder to be empty");
  assert.deepEqual(left, []);
});
