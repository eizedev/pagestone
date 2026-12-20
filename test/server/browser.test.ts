// The print browser at the server's start (decision 0007): with browser.autoInstall the server
// installs a missing browser before it reports ready, never during a request; without it, it
// stops, and its log names the ways to install it. The installer is a fake: nothing downloads.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BrowserInstallError, type PrintBrowser } from "../../src/engine/index.ts";
import type { BrowserSteps } from "../../src/server/browser.ts";
import type { Routes } from "../../src/server/routes.ts";
import { startServer } from "../../src/server/index.ts";
import { waitFor } from "../wait.ts";
import { fakeEngine, freePort } from "./helpers.ts";

const MISSING: PrintBrowser = {
  build: { title: "Chrome Headless Shell", version: "159.0.8154.6", revision: "1255" },
  folder: { path: "/home/me/.cache/pagestone/browsers", own: true },
  state: "outdated",
  older: ["1250"],
};

/** A server with a fake engine and fake steps whose installer waits for `install`. */
async function serverWith(env: NodeJS.ProcessEnv, install: () => Promise<readonly string[]>) {
  const calls: string[] = [];
  const engine = fakeEngine();
  engine.start = () => {
    calls.push("start");
    return Promise.resolve();
  };
  const print = engine.print;
  engine.print = (html, job) => {
    calls.push("print");
    return print(html, job);
  };
  const browserSteps: BrowserSteps = {
    printBrowser: () => MISSING,
    installPrintBrowser: () => {
      calls.push("install");
      return install();
    },
  };
  const log = { text: "" };
  let routes: Routes | undefined;
  const server = await startServer({
    env: { PAGESTONE_SERVER_PORT: await freePort(), PAGESTONE_LOG_FORMAT: "json", ...env },
    stderr: { write: (text: string) => (log.text += text) },
    engine,
    browserSteps,
    onRoutes: (made) => (routes = made),
  });
  assert.ok(typeof server !== "number" && routes !== undefined);
  const { slots } = routes;
  const lines = () =>
    log.text
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  return { server, calls, lines, slots };
}

/** A request with one heading, which the fake engine prints. */
const REQUEST = {
  schemaVersion: 1,
  report: {
    schemaVersion: 1,
    title: "T",
    sections: [{ blocks: [{ type: "heading", text: "T" }] }],
  },
};

const readyz = async (url: string) => (await fetch(`${url}/readyz`)).status;

test("without browser.autoInstall, a missing browser stops the server with the ways to install it", async () => {
  const { server, calls, lines } = await serverWith({}, () => Promise.resolve([]));
  await assert.rejects(server.ready);
  assert.deepEqual(calls, [], "nothing installed, no browser started");
  const stop = lines().find((line) => line.level === "error");
  assert.ok(stop !== undefined, "a line says why it stops");
  assert.equal(stop.code, "browser-missing");
  const msg = String(stop.msg);
  assert.match(
    msg,
    /^The server stops: The print browser .* is not installed\. Only an older build \(1250\) is there/,
  );
  assert.match(msg, /run "pagestone install-browser" once/);
  assert.match(msg, /browser\.autoInstall to true \(PAGESTONE_BROWSER_AUTO_INSTALL=true\)/);
  assert.match(msg, /container image/);
});

test("with browser.autoInstall, the server installs before it is ready, and logs it", async () => {
  let finish: (removed: readonly string[]) => void = () => undefined;
  const installing = new Promise<readonly string[]>((resolve) => (finish = resolve));
  const env = { PAGESTONE_BROWSER_AUTO_INSTALL: "true" };
  const { server, calls, lines, slots } = await serverWith(env, () => installing);
  try {
    // the install runs: the server listens, but is not ready, and a render waits for the install
    // rather than start the engine, which would remember a failed start (browser.ts)
    assert.equal(await readyz(server.url), 503);
    const render = fetch(`${server.url}/v1/render`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(REQUEST),
    });
    // the render holds the one slot while its print waits for the install
    await waitFor("the render holds its slot", () => slots.full);
    assert.deepEqual(calls, ["install"]);
    finish(["1250"]);
    await server.ready;
    assert.equal((await render).status, 200);
    assert.deepEqual(calls.slice(0, 1), ["install"]);
    assert.deepEqual(calls.slice(1).sort(), ["print", "start"]);
    assert.equal(await readyz(server.url), 200);
    const events = lines().map((line) => line.event);
    assert.ok(events.indexOf("browser_install") < events.indexOf("browser_installed"));
    const done = lines().find((line) => line.event === "browser_installed");
    assert.equal(done?.removed, "1250");
  } finally {
    await server.close();
  }
});

test("a failed install stops the server with browser-install and Playwright's reason", async () => {
  const run = { code: 1, signal: null, stdout: "Error: no route to host", stderr: "" };
  const env = { PAGESTONE_BROWSER_AUTO_INSTALL: "true" };
  const { server, calls, lines } = await serverWith(env, () =>
    Promise.reject(new BrowserInstallError(run)),
  );
  await assert.rejects(server.ready);
  assert.deepEqual(calls, ["install"]);
  const stop = lines().find((line) => line.level === "error");
  assert.ok(stop !== undefined, "a line says why it stops");
  assert.equal(stop.code, "browser-install");
  assert.match(String(stop.msg), /Playwright said: Error: no route to host/);
});
