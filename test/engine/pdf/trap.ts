// What the print tests watch with: a trap server that records every connection Chromium makes, a
// launcher that sends all of Chromium's traffic to it, a reader for what a PDF holds, and a document
// that is slow to print with a wait for what happens while it prints, a browser whose pages navigate
// after they load, the check of an engine's error, and an engine whose start fits a loaded machine.
//
// The trap listens on 127.0.0.1. Chromium reaches it in two ways: directly, for an address on the
// loopback interface, and as its proxy, for every other address. So a request to a cloud metadata
// address or to a font host lands here too, and nothing leaves the machine even when a layer fails.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, BrowserContext } from "playwright-core";
import { chromium } from "playwright-core";
import {
  createChromiumEngine,
  PdfEngineError,
  type ChromiumEngineOptions,
} from "../../../src/engine/index.ts";
import type { Launch } from "../../../src/engine/pdf/chromium/launch.ts";

export interface Trap {
  /** The trap's own address, such as `http://127.0.0.1:1234`. */
  origin: string;
  /** Every request, `METHOD target`, and the number of TCP connections, also those without one. */
  requests: string[];
  connections: () => number;
  close: () => Promise<void>;
}

/** A 1 by 1 PNG: if the trap's answer reaches the page, the PDF holds an image. */
export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

export async function startTrap(): Promise<Trap> {
  const requests: string[] = [];
  let connections = 0;
  const server = createServer((request, response) => {
    requests.push(`${request.method ?? ""} ${request.url ?? ""}`);
    response.setHeader("Content-Type", "image/png");
    response.end(PNG);
  });
  server.on("connection", () => (connections += 1));
  server.on("connect", (request, socket) => {
    requests.push(`CONNECT ${request.url ?? ""}`);
    socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${String(port)}`,
    requests,
    connections: () => connections,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}

/** The contexts that hold a browser's profile, which the engine keeps open without a page. */
const profiles = new WeakSet<BrowserContext>();

/** The contexts of a browser's jobs: every one but the profile's. */
export const jobContexts = (browser: Browser): BrowserContext[] =>
  browser.contexts().filter((context) => !profiles.has(context));

/** A browser of the test's own, not the engine's, with every request that leaves it sent to the trap. */
export const trappedBrowser = (trap: Trap): Promise<Browser> =>
  chromium.launch({ proxy: { server: trap.origin } });

/**
 * Launches Chromium as the engine asks, and adds each browser to `launched`. Without `trap` it
 * changes nothing; with it, every request that leaves the browser goes to the trap.
 */
export function launchInto(trap?: Trap, launched: Browser[] = []): Launch {
  return async (profile, options) => {
    const proxy = trap === undefined ? {} : { proxy: { server: trap.origin } };
    const context = await chromium.launchPersistentContext(profile, { ...options, ...proxy });
    profiles.add(context);
    const browser = context.browser();
    if (browser !== null) launched.push(browser);
    return context;
  };
}

/**
 * `browser`, but each page it opens goes to `url` right after `setContent` loaded its document, as
 * a navigation the page itself started would: the markup check refuses a meta refresh before the
 * document loads, so this is how a test sees a navigation during a job.
 */
export function navigatingAfterLoad(browser: Browser, url: string): Browser {
  const navigating = Object.create(browser) as Browser;
  navigating.newContext = async (contextOptions) => {
    const context = await browser.newContext(contextOptions);
    const newPage = context.newPage.bind(context);
    context.newPage = async () => {
      const page = await newPage();
      const setContent = page.setContent.bind(page);
      page.setContent = async (html, options) => {
        await setContent(html, options);
        await page.goto(url);
      };
      return page;
    };
    return context;
  };
  return navigating;
}

/** The images and link targets of a PDF, read from its object dictionaries, which are not packed. */
export function pdfFacts(pdf: Uint8Array): { images: number; links: string[] } {
  const text = Buffer.from(pdf).toString("latin1");
  return {
    images: text.match(/\/Subtype\s*\/Image\b/g)?.length ?? 0,
    links: [...text.matchAll(/\/URI\s*\(((?:\\.|[^\\)])*)\)/g)].map((m) => m[1] ?? ""),
  };
}

/** A document that takes Chromium seconds to print: long enough for a test to act while it prints. */
export const LARGE = `<!doctype html><html lang=en><title>T</title><table>${"<tr><td>row</td><td>value</td></tr>".repeat(40_000)}</table>`;

/** What `find` returns once it is defined, checked every 10 ms for up to 4 s. */
export async function until<T>(find: () => T | undefined, what: string): Promise<T> {
  for (let tries = 0; tries < 400; tries += 1) {
    const found = find();
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`waited in vain for ${what}`);
}

/** A temporary folder with files, removed by `remove`. */
export function tempFiles(files: Record<string, string | Buffer>) {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-test-"));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return {
    dir,
    remove: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Whether `promise` rejects with a PdfEngineError of `code`. */
export async function rejectsWith(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof PdfEngineError, String(error));
    assert.equal(error.code, code);
    return true;
  });
}

/**
 * How long a test's browser may take to start. npm test runs the test files in parallel, and many
 * of them start browsers; on a loaded machine a start has taken longer than the engine's default of
 * 30 s, and then failed with launch instead of what the test checks. The limit holds per start; in
 * a test with one start it leaves the runner's 60 s per test room for the check, the close and the
 * removal of the browser's folder.
 */
const LOADED_START_MS = 45_000;

/** A Chromium engine with `options`, whose browser start fits a loaded machine. */
export function testEngine(
  options: ChromiumEngineOptions = {},
): ReturnType<typeof createChromiumEngine> {
  return createChromiumEngine({ startTimeoutMs: LOADED_START_MS, ...options });
}
