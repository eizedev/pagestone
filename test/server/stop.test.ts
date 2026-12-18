// How the REST server stops, and what it does for a caller that leaves: the render that runs
// answers before the stop ends, a stop during the browser's start is no failure, and a caller that
// leaves while it waits is never rendered.
import assert from "node:assert/strict";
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
