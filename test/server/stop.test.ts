// How the REST server stops, and what it does for a caller that leaves: the render that runs
// answers before the stop ends, a stop during the browser's start is no failure, and a caller that
// leaves while it waits is never rendered; a connection that never ends is ended past the limit.
import assert from "node:assert/strict";
import { connect } from "node:net";
import { test } from "node:test";
import { startServer } from "../../src/server/index.ts";
import { FAKE_PDF, fakeEngine, freePort, invoice, postJson, started } from "./helpers.ts";

test("a stop lets the render that runs finish and answer", async () => {
  const running = await started();
  let finish: () => void = () => undefined;
  running.engine.print = () =>
    new Promise(
      (resolve) =>
        (finish = () => {
          resolve(FAKE_PDF);
        }),
    );
  const answer = postJson(running.server, "/v1/render", invoice());
  await new Promise((resolve) => setTimeout(resolve, 200));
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
  let prints = 0;
  let finish: () => void = () => undefined;
  running.engine.print = () => {
    prints += 1;
    return prints === 1
      ? new Promise(
          (resolve) =>
            (finish = () => {
              resolve(FAKE_PDF);
            }),
        )
      : Promise.resolve(FAKE_PDF);
  };
  try {
    const first = postJson(running.server, "/v1/render", invoice());
    await new Promise((resolve) => setTimeout(resolve, 200));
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
    assert.equal(prints, 2);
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
