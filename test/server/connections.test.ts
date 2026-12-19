// How long the server waits for a request, and how many connections it holds: a caller who sends
// slowly gets 408, a connection past server.maxConnections is closed at once, and settings that do
// not fit together stop the start.
import assert from "node:assert/strict";
import { once } from "node:events";
import { connect, type Socket } from "node:net";
import { test } from "node:test";
import { settingsWith } from "../../src/engine/index.ts";
import { createHttpServer } from "../../src/server/connections.ts";
import { startServer } from "../../src/server/index.ts";
import { createLog } from "../../src/server/log.ts";
import { FAKE_PDF, fakeEngine, freePort, invoice, linesOf, postJson, started } from "./helpers.ts";
import { waitFor } from "../wait.ts";

/** A raw connection to `url`, and everything the server sends on it until it closes. */
async function rawConnection(url: string): Promise<{ socket: Socket; answer: Promise<string> }> {
  const { hostname, port } = new URL(url);
  const socket = connect(Number(port), hostname);
  await once(socket, "connect");
  let text = "";
  socket.on("data", (chunk: Buffer) => (text += chunk.toString()));
  // a reset closes it as well
  socket.on("error", () => undefined);
  const answer = once(socket, "close").then(() => text);
  return { socket, answer };
}

/** Rejects when `promise` takes longer than `ms`. */
function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${what} took longer than ${String(ms)} ms`));
    }, ms);
  });
  return Promise.race([promise, late]).finally(() => {
    clearTimeout(timer);
  });
}

test("a caller who sends its headers or its body too slowly gets 408", async () => {
  const running = await started({
    PAGESTONE_SERVER_HEADERS_TIMEOUT_MS: "300",
    PAGESTONE_SERVER_REQUEST_TIMEOUT_MS: "600",
  });
  try {
    const { host } = new URL(running.server.url);
    // headers that never end
    const headers = await rawConnection(running.server.url);
    headers.socket.write(`GET /healthz HTTP/1.1\r\nHost: ${host}\r\n`);
    // headers that end, then a body that stops short of its length
    const body = await rawConnection(running.server.url);
    body.socket.write(
      `POST /v1/render HTTP/1.1\r\nHost: ${host}\r\nContent-Type: application/json\r\n` +
        "Content-Length: 100\r\n\r\n{",
    );
    // the limit plus the server's check once a second, with room for a busy machine
    for (const [answer, what] of [
      [headers.answer, "headers"],
      [body.answer, "body"],
    ] as const) {
      assert.match(await within(answer, 5000, what), /^HTTP\/1\.1 408 /, what);
    }
  } finally {
    await running.server.close();
  }
});

test("a render slower than server.requestTimeoutMs still answers, as the limit ends with the request", async () => {
  const engine = fakeEngine();
  // past the limit and the server's check once a second
  engine.print = () =>
    new Promise((resolve) =>
      setTimeout(() => {
        resolve(FAKE_PDF);
      }, 1500),
    );
  const running = await started(
    { PAGESTONE_SERVER_HEADERS_TIMEOUT_MS: "200", PAGESTONE_SERVER_REQUEST_TIMEOUT_MS: "300" },
    engine,
  );
  try {
    const response = await postJson(running.server, "/v1/render", invoice());
    assert.equal(response.status, 200);
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), FAKE_PDF);
  } finally {
    await running.server.close();
  }
});

test("a connection past server.maxConnections is closed at once, and the log says so", async () => {
  const running = await started({
    PAGESTONE_SERVER_MAX_CONNECTIONS: "2",
    PAGESTONE_LOG_FORMAT: "json",
  });
  const held = [await rawConnection(running.server.url), await rawConnection(running.server.url)];
  try {
    const past = await rawConnection(running.server.url);
    assert.equal(await within(past.answer, 2000, "the third connection"), "");
    // the two it holds still answer
    const { host } = new URL(running.server.url);
    for (const { socket } of held) {
      socket.write(`GET /healthz HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);
    }
    for (const { answer } of held) assert.match(await answer, /^HTTP\/1\.1 200 /);
    const line = await waitFor("the line on the closed connection", () =>
      linesOf(running).find(({ event }) => event === "connections_full"),
    );
    assert.equal(line.level, "warn");
    assert.equal(line.dropped, 1);
  } finally {
    for (const { socket } of held) socket.destroy();
    await running.server.close();
  }
});

test("a headers limit longer than the request's stops the start with exit code 2", async () => {
  let stderr = "";
  const result = await startServer({
    env: {
      PAGESTONE_SERVER_PORT: await freePort(),
      PAGESTONE_SERVER_HEADERS_TIMEOUT_MS: "2000",
      PAGESTONE_SERVER_REQUEST_TIMEOUT_MS: "1000",
      PAGESTONE_LOG_FORMAT: "json",
    },
    stderr: { write: (text: string) => (stderr += text) },
    engine: fakeEngine(),
  });
  assert.equal(result, 2);
  const line = linesOf({ stderr })[0] ?? {};
  assert.equal(line.code, "settings-invalid");
  assert.match(
    String(line.msg),
    /server\.headersTimeoutMs \(2000\) is longer than server\.requestTimeoutMs \(1000\)/,
  );
});

test("closed connections are told at once, then once a minute while more come", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let text = "";
  const log = createLog(
    { level: "info", format: "json" },
    { write: (line: string) => (text += line) },
  );
  const server = createHttpServer(settingsWith().server, log, () => undefined);
  const told = () => linesOf({ stderr: text }).map(({ dropped }) => dropped);
  const drop = (count: number) => {
    for (let index = 0; index < count; index += 1) server.emit("drop");
  };
  drop(3);
  assert.deepEqual(told(), [1]);
  t.mock.timers.tick(60_000);
  assert.deepEqual(told(), [1, 2]);
  drop(4);
  t.mock.timers.tick(59_999);
  assert.deepEqual(told(), [1, 2], "not before the minute is over");
  t.mock.timers.tick(1);
  assert.deepEqual(told(), [1, 2, 4]);
  // a quiet minute ends the summaries, and the next one is told at once
  t.mock.timers.tick(60_000);
  drop(1);
  assert.deepEqual(told(), [1, 2, 4, 1]);
});
