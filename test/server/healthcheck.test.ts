// The container's health check (docker/healthcheck.mjs) against a server: healthy when /readyz
// answers 200, unhealthy when it answers 503 or nothing listens on the port.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { fakeEngine, freePort, started } from "./helpers.ts";
import { startServer } from "../../src/server/index.ts";

const CHECK = fileURLToPath(new URL("../../docker/healthcheck.mjs", import.meta.url));

/** The exit code of the health check for `port`; run apart, so this process's server answers it. */
function check(port: string): Promise<number> {
  return new Promise((resolve) => {
    execFile(process.execPath, [CHECK], { env: { PAGESTONE_SERVER_PORT: port } }, (error) => {
      resolve(error === null ? 0 : Number(error.code));
    });
  });
}

test("the health check passes on a ready server only", async () => {
  const running = await started();
  try {
    assert.equal(await check(new URL(running.server.url).port), 0);
  } finally {
    await running.server.close();
  }
  // a browser that never starts: the server listens, but is not ready
  const engine = fakeEngine();
  engine.start = () => new Promise(() => undefined);
  const port = await freePort();
  const waiting = await startServer({
    env: { PAGESTONE_SERVER_PORT: port },
    stderr: { write: () => true },
    engine,
  });
  assert.ok(typeof waiting !== "number");
  try {
    assert.equal(await check(port), 1);
  } finally {
    await waiting.close();
  }
  assert.equal(await check(await freePort()), 1);
});
