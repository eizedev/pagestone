// A REST server started in the test process with a print engine that prints no PDF: it answers
// with fixed bytes, or what a test makes it do, so the routes are tested without a browser.
// test/server/render.test.ts prints with Chromium.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import {
  DEFAULT_BRANDING,
  type ChromiumEngine,
  type PdfJob,
  type RenderRequest,
  type Settings,
} from "../../src/engine/index.ts";
import { startServer, type RunningServer } from "../../src/server/index.ts";
import type { Renderer } from "../../src/server/render.ts";
import { RenderTimes } from "../../src/server/render-times.ts";
import { Slots } from "../../src/server/slots.ts";

/** The bytes the fake engine prints, unless a test says otherwise. */
export const FAKE_PDF = new TextEncoder().encode("%PDF-1.7 fake");

/** What a test makes the fake engine do. */
export interface FakeEngine extends ChromiumEngine {
  /** Replaces what a print does; by default it answers FAKE_PDF. */
  print: (html: string, job?: PdfJob) => Promise<Uint8Array>;
  /** Replaces what a start does; by default it resolves. */
  start: () => Promise<void>;
  closed: boolean;
}

export function fakeEngine(): FakeEngine {
  const engine: FakeEngine = {
    closed: false,
    start: () => Promise.resolve(),
    print: () => Promise.resolve(FAKE_PDF),
    close: () => {
      engine.closed = true;
      return Promise.resolve();
    },
    renderMermaid: () => Promise.reject(new Error("no diagrams here")),
  };
  return engine;
}

/**
 * A port of loopback that is free now. The server's setting takes no 0 for "any port", since an
 * operator must know where it listens, so the test asks the system for one first.
 */
export function freePort(): Promise<string> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      probe.close(() => {
        resolve(String(port));
      });
    });
  });
}

/** A started server and what it wrote to standard error. */
export interface Started {
  readonly server: RunningServer;
  readonly engine: FakeEngine;
  stderr: string;
}

/** How long a render is taken to last before the server finished one. */
export const TYPICAL_RENDER_MS = new RenderTimes().mean;

/**
 * A renderer with `settings`, one slot whatever the machine has, the default wait list and a
 * fake engine, for tests that render without a server.
 */
export function rendererOf(
  settings: Settings,
  engine = fakeEngine(),
): Renderer & {
  engine: FakeEngine;
} {
  const slots = new Slots({ count: 1, waitList: 4, waitPerCaller: 2 });
  return { engine, settings, branding: DEFAULT_BRANDING, slots, times: new RenderTimes() };
}

/**
 * Starts a server on a free port of loopback with `env` over a clean environment, and waits for
 * its browser; the caller closes it. It has one slot, whatever the machine has, unless `env`
 * sets another number.
 */
export async function started(
  env: NodeJS.ProcessEnv = {},
  engine = fakeEngine(),
): Promise<Started> {
  const result: { stderr: string } = { stderr: "" };
  const server = await startServer({
    env: {
      PAGESTONE_SERVER_PORT: await freePort(),
      PAGESTONE_LIMITS_CONCURRENCY_SLOTS: "1",
      ...env,
    },
    stderr: { write: (text: string) => (result.stderr += text) },
    engine,
  });
  assert.notEqual(typeof server, "number", result.stderr);
  const running = server as RunningServer;
  await running.ready;
  return Object.assign(result, { server: running, engine });
}

/** A valid render request: the invoice example, with nothing to read from elsewhere. */
export function invoice(): RenderRequest {
  return JSON.parse(readExample("invoice.json")) as RenderRequest;
}

/** An example request's text. */
export function readExample(file: string): string {
  return readFileSync(new URL(`../../examples/${file}`, import.meta.url), "utf8");
}

/** Sends `body` as JSON to `path`. */
export function postJson(server: RunningServer, path: string, body: unknown): Promise<Response> {
  return fetch(new URL(path, server.url), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

/** The status and code of the problem `response` answers with. */
export async function problemOf(response: Response): Promise<[number, string]> {
  const body = (await response.json()) as { code: string; type: string; status: number };
  assert.equal(body.type, "about:blank");
  assert.equal(body.status, response.status);
  return [response.status, body.code];
}
