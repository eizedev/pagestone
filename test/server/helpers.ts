// A REST server started in the test process with a print engine that prints no PDF: it answers
// with fixed bytes, or what a test makes it do, so the routes are tested without a browser.
// test/server/render.test.ts prints with Chromium.
import assert from "node:assert/strict";
import { request, type ClientRequest } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import {
  type ChromiumEngine,
  type PdfJob,
  type RenderRequest,
  type Settings,
} from "../../src/engine/index.ts";
import { startServer, type RunningServer } from "../../src/server/index.ts";
import type { Renderer } from "../../src/server/render.ts";
import type { Routes } from "../../src/server/routes.ts";
import { RenderTimes } from "../../src/server/render-times.ts";
import { Slots } from "../../src/server/slots.ts";
import { waitFor } from "../wait.ts";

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
    stuck: () => false,
    sandboxLayers: () => Promise.resolve("namespaces+seccomp"),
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

/** A started server, what its routes share, and what it wrote to standard error. */
export interface Started {
  readonly server: RunningServer;
  readonly engine: FakeEngine;
  /** What the routes share, for a test that waits on the wait list or the bodies being read. */
  readonly routes: Routes;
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
  return { engine, settings, slots, times: new RenderTimes() };
}

/**
 * A folder with no docs site, the default of the tests: the server's own default, `site/` of the
 * repository, holds a site wherever someone built the docs.
 */
export const NO_DOCS = fileURLToPath(new URL("./no-docs-site/", import.meta.url));

/** The inline script of the fake docs site's pages, as the theme writes one. */
export const DOCS_SCRIPT = 'document.documentElement.dataset.ready="yes"';

/**
 * A fake docs site in a new temporary folder, which the caller removes: a home page, a page in a
 * folder, a stylesheet, and a link to a file outside the folder, which must not be served.
 */
export function docsSite(): string {
  const root = mkdtempSync(join(tmpdir(), "pagestone-docs-test-"));
  const site = join(root, "site");
  const files: Record<string, string> = {
    "index.html": `<!doctype html><title>Home</title><script>${DOCS_SCRIPT}</script>`,
    "reference/rest-api/index.html": "<!doctype html><title>REST API</title>",
    "assets/site.css": "body { color: black }",
    "search.json": "{}",
    "assets/examples/showcase.csv": "month,total",
    "assets/examples/showcase.pdf": "%PDF-",
    "reference/rest-api/index.md": "# REST API",
  };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(site, name)), { recursive: true });
    writeFileSync(join(site, name), text);
  }
  writeFileSync(join(root, "secret.txt"), "outside the site");
  symlinkSync(join(root, "secret.txt"), join(site, "secret.txt"));
  return site;
}

/**
 * Starts a server on a free port of loopback with `env` over a clean environment, and waits for
 * its browser; the caller closes it. It has one slot, whatever the machine has, unless `env`
 * sets another number.
 */
export async function started(
  env: NodeJS.ProcessEnv = {},
  engine = fakeEngine(),
  docsDir = NO_DOCS,
): Promise<Started> {
  const result: { stderr: string; routes?: Routes } = { stderr: "" };
  const server = await startServer({
    env: {
      PAGESTONE_SERVER_PORT: await freePort(),
      PAGESTONE_LIMITS_CONCURRENCY_SLOTS: "1",
      ...env,
    },
    stderr: { write: (text: string) => (result.stderr += text) },
    engine,
    docsDir,
    onRoutes: (routes) => (result.routes = routes),
  });
  assert.notEqual(typeof server, "number", result.stderr);
  const running = server as RunningServer;
  await running.ready;
  const { routes } = result;
  assert.ok(routes);
  // the same object, which the server's stderr keeps writing to
  return Object.assign(result, { routes, server: running, engine });
}

/** A line of a started server's log, parsed. */
export type LogLine = Record<string, unknown>;

/** The JSON lines a started server wrote, each parsed; a line that is no JSON fails. */
export function linesOf(running: Pick<Started, "stderr">): LogLine[] {
  return running.stderr
    .split("\n")
    .filter((text) => text !== "")
    .map((text) => JSON.parse(text) as LogLine);
}

/**
 * The log line of the request `response` answered, found by its X-Request-Id once written: the
 * line comes when the response closes.
 */
export function lineOf(running: Pick<Started, "stderr">, response: Response): Promise<LogLine> {
  const id = response.headers.get("x-request-id");
  return waitFor(`a line for the request ${String(id)}`, () =>
    linesOf(running).find((each) => each.requestId === id),
  );
}

/**
 * The lines a started server wrote from line `from` on, up to a request sent now: its line comes
 * after those of every request answered before, so a line that is missing here was never written.
 * The server must log requests at info.
 */
export async function linesUntilNow(running: Started, from: number): Promise<LogLine[]> {
  const marker = await fetch(new URL("/v1/openapi.json", running.server.url));
  await marker.arrayBuffer();
  const line = await lineOf(running, marker);
  const lines = linesOf(running);
  return lines.slice(
    from,
    lines.findIndex((each) => each.requestId === line.requestId),
  );
}

/** Waits until `count` requests wait for a slot of a started server. */
export function waiting(running: Started, count: number): Promise<true> {
  const { slots } = running.routes;
  return waitFor(
    () => `${String(count)} waiting for a slot (${String(slots.waiting)} wait)`,
    () => slots.waiting === count,
  );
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

/** A request to `path` whose body is announced but never sent; `answer` settles once the server answers. */
export function announced(
  running: Started,
  path: string,
): { sending: ClientRequest; answer: Promise<Response> } {
  const sending = request(new URL(path, running.server.url), {
    method: "POST",
    headers: { "content-type": "application/json", "content-length": "1000000" },
  });
  const answer = new Promise<Response>((resolve, reject) => {
    sending.on("response", (response) => {
      const headers = new Headers();
      for (const [name, value] of Object.entries(response.headers)) {
        if (typeof value === "string") headers.set(name, value);
      }
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => {
        resolve(
          new Response(Buffer.concat(chunks), { status: response.statusCode ?? 500, headers }),
        );
      });
    });
    // a request the test ends itself has no answer to wait for
    sending.on("error", (error) => {
      if (!sending.destroyed) reject(error);
    });
  });
  sending.flushHeaders();
  return { sending, answer };
}
