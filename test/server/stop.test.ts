// How the REST server stops, and what it does for a caller that leaves: the render that runs
// answers before the stop ends, a stop during the browser's start is no failure, and a caller that
// leaves while it waits is never rendered; a connection that never ends is ended past the limit.
import assert from "node:assert/strict";
import { connect } from "node:net";
import { test } from "node:test";
import { startServer } from "../../src/server/index.ts";
import {
  FAKE_PDF,
  fakeEngine,
  freePort,
  invoice,
  postJson,
  started,
  type Started,
} from "./helpers.ts";

/**
 * Holds the next print of `running` until `finish` is called: `printing` settles when the print
 * has begun.
 */
function heldPrint(running: Started): { printing: Promise<void>; finish: () => void } {
  let finish: () => void = () => {
    throw new Error("finish before the print began");
  };
  const printing = new Promise<void>((begun) => {
    running.engine.print = () =>
      new Promise((resolve) => {
        finish = () => {
          resolve(FAKE_PDF);
        };
        begun();
      });
  });
  return {
    printing,
    finish: () => {
      finish();
    },
  };
}

test("a stop lets the render that runs finish and answer", async () => {
  const running = await started();
  const { printing, finish } = heldPrint(running);
  const answer = postJson(running.server, "/v1/render", invoice());
  // the stop begins once the render prints, however long the way there takes on a busy machine
  await printing;
  let stopped = false;
  const stop = running.server.close().then(() => (stopped = true));
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(stopped, false);
  finish();
  assert.equal((await answer).status, 200);
  await stop;
  assert.ok(running.engine.closed);
});

test("a caller that leaves while it waits is never rendered", async () => {
  const running = await started();
  const { printing, finish } = heldPrint(running);
  try {
    const first = postJson(running.server, "/v1/render", invoice());
    await printing;
    // the prints after the held one
    let prints = 0;
    running.engine.print = () => {
      prints += 1;
      return Promise.resolve(FAKE_PDF);
    };
    const leaving = new AbortController();
    const second = fetch(new URL("/v1/render", running.server.url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(invoice()),
      signal: leaving.signal,
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    leaving.abort();
    await assert.rejects(second);
    await new Promise((resolve) => setTimeout(resolve, 100));
    finish();
    assert.equal((await first).status, 200);
    assert.equal((await postJson(running.server, "/v1/render", invoice())).status, 200);
    assert.equal(prints, 1);
  } finally {
    await running.server.close();
  }
});

test("a stop while the browser starts is no failure of the start", async () => {
  const engine = fakeEngine();
  let fail: (error: Error) => void = () => undefined;
  engine.start = () => new Promise((_resolve, reject) => (fail = reject));
  const server = await startServer({
    env: { PAGESTONE_SERVER_PORT: await freePort() },
    stderr: { write: () => true },
    engine,
  });
  assert.ok(typeof server !== "number");
  const stopped = server.close();
  fail(new Error("closed while starting"));
  await server.ready;
  await stopped;
  assert.ok(engine.closed);
});

test(
  "a stop ends a connection still open 5 s after the time limit",
  { timeout: 30_000 },
  async () => {
    const running = await started({ PAGESTONE_LIMITS_JOB_TIMEOUT_MS: "100" });
    const { port } = new URL(running.server.url);
    const socket = connect(Number(port), "127.0.0.1");
    socket.on("error", () => undefined);
    // a body that never ends
    socket.write(
      "POST /v1/render HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{",
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    const begun = performance.now();
    await running.server.close();
    const took = performance.now() - begun;
    assert.ok(took >= 4500 && took < 9000, `stopped after ${String(took)} ms`);
    socket.destroy();
  },
);

test("a server that stops answers /readyz with 503 on a request it still has", async () => {
  const running = await started();
  const socket = connect(Number(new URL(running.server.url).port), "127.0.0.1");
  await new Promise((resolve) => socket.once("connect", resolve));
  let answer = "";
  socket.on("data", (chunk: Buffer) => (answer += chunk.toString()));
  const ended = new Promise((resolve) => socket.once("close", resolve));
  // the request has begun before the stop, so the stop waits for it
  socket.write("GET /readyz HTTP/1.1\r\nHost: test\r\n");
  await new Promise((resolve) => setTimeout(resolve, 100));
  const stop = running.server.close();
  socket.end("\r\n");
  await ended;
  await stop;
  assert.match(answer, /^HTTP\/1\.1 503 /);
  assert.match(answer, /"code":"not-ready","detail":"The server is shutting down\."/);
});
