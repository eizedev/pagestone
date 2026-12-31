// An answer nobody takes: past server.stallTimeoutMs the server closes its connection, on every
// route that sends one, and its place comes free. A caller that takes it slowly gets all of it.
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { rendersHeld } from "../../src/server/reading.ts";
import { heldRequests } from "../../src/server/mcp/route.ts";
import { monthly } from "../engine/reports/own.ts";
import { waitFor } from "../wait.ts";
import { create, until, type Status } from "./jobs-helpers.ts";
import {
  docsSite,
  fakeEngine,
  invoice,
  linesOf,
  NO_DOCS,
  started,
  type Started,
} from "./helpers.ts";

/** Far more than the system keeps for a connection whose caller reads nothing. */
const LARGE = new Uint8Array(24 * 1024 * 1024).fill(0x20);

/** The shortest limit worth setting here: the server looks at its connections once a second. */
const STALL_MS = 1000;

const serve = (docsDir = NO_DOCS, env: NodeJS.ProcessEnv = {}): Promise<Started> => {
  const engine = fakeEngine();
  engine.print = () => Promise.resolve(LARGE);
  const settings = { PAGESTONE_SERVER_STALL_TIMEOUT_MS: String(STALL_MS), ...env };
  return started(settings, engine, docsDir);
};

/** A request sent on a connection of its own, whose answer is not read until the test reads it. */
function unread(running: Started, method: string, path: string, body = ""): Socket {
  const { port, host } = new URL(running.server.url);
  const socket = connect(Number(port), "127.0.0.1");
  // the server's reset, once it gave the caller up
  socket.on("error", () => undefined);
  socket.pause();
  socket.write(
    `${method} ${path} HTTP/1.1\r\nHost: ${host}\r\nContent-Type: application/json\r\n` +
      "Accept: application/json, text/event-stream\r\n" +
      `Content-Length: ${String(Buffer.byteLength(body))}\r\n\r\n${body}`,
  );
  return socket;
}

/** A call whose answer is LARGE and more: the list of the reports of wideReports. */
const LIST = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "tools/call",
  params: { name: "list_reports", arguments: {} },
});

/** A folder of reports with so many long column names that their list is LARGE. */
function wideReports(folder: string): string {
  mkdirSync(folder);
  const report = monthly();
  const types = Array.from({ length: 200 }, (_, index) => ({
    column: `${String(index)}-${"c".repeat(450)}`,
    type: "text",
  }));
  const wide = JSON.stringify({ ...report, data: report.data?.map((set) => ({ ...set, types })) });
  for (let index = 0; index < 150; index += 1)
    writeFileSync(join(folder, `r${String(index)}.json`), wide);
  return folder;
}

/** Each route with an answer of any size: the request for it, and the places it holds meanwhile. */
const ANSWERS: Readonly<
  Record<string, (running: Started) => Promise<{ socket: Socket; held?: () => number }>>
> = {
  "POST /v1/render": (running) =>
    Promise.resolve({
      socket: unread(running, "POST", "/v1/render", JSON.stringify(invoice())),
      held: () => rendersHeld(running.routes).total,
    }),
  "POST /mcp": (running) =>
    Promise.resolve({
      socket: unread(running, "POST", "/mcp", LIST),
      held: () => heldRequests(running.routes),
    }),
  "GET /v1/jobs/{id}/result": async (running) => {
    const { id } = (await (await create(running)).json()) as Status;
    await until(running, id, "succeeded");
    return { socket: unread(running, "GET", `/v1/jobs/${id}/result`) };
  },
  "GET /v1/downloads/{key}": async (running) => {
    const { id } = (await (await create(running)).json()) as Status;
    await until(running, id, "succeeded");
    const { key } = running.routes.jobs.downloads.issue(id);
    return { socket: unread(running, "GET", `/v1/downloads/${key}`) };
  },
  "GET /docs/{page}": (running) =>
    Promise.resolve({ socket: unread(running, "GET", "/docs/large.pdf") }),
};

for (const [route, ask] of Object.entries(ANSWERS)) {
  test(`${route}: an answer nobody takes ends past server.stallTimeoutMs, and the log says so`, async () => {
    const site = docsSite();
    writeFileSync(join(site, "large.pdf"), LARGE);
    const reports = wideReports(join(dirname(site), "wide-reports"));
    const running = await serve(site, { PAGESTONE_REPORTS_DIR: reports });
    const { socket, held } = await ask(running);
    try {
      if (held !== undefined) await waitFor("the request holds its place", () => held() === 1);
      const line = await waitFor("the line of the answer nobody took", () =>
        linesOf(running).find((each) => each.route === route && each.reason !== undefined),
      );
      assert.deepEqual(
        [line.reason, line.level, line.outcome, line.status],
        ["stalled", "warn", "error", undefined],
      );
      assert.ok(Number(line.ms) >= STALL_MS, `after ${String(line.ms)} ms`);
      if (held !== undefined) assert.equal(held(), 0, "its place is free");
    } finally {
      socket.destroy();
      await running.server.close();
      rmSync(dirname(site), { recursive: true, force: true });
    }
  });
}

test("a caller that takes its answer slowly gets all of it, however long that takes", async () => {
  const running = await serve();
  const socket = unread(running, "POST", "/v1/render", JSON.stringify(invoice()));
  try {
    const begun = performance.now();
    let taken = 0;
    // a steady pace that needs three times the limit: as much of the answer as of the time
    while (taken < LARGE.byteLength && !socket.destroyed) {
      const due = ((performance.now() - begun) / (3 * STALL_MS)) * LARGE.byteLength;
      while (taken < due) {
        const chunk = socket.read() as Buffer | null;
        if (chunk === null) break;
        taken += chunk.length;
      }
      await setTimeout(10);
    }
    assert.ok(taken >= LARGE.byteLength, `only ${String(taken)} bytes came`);
    assert.ok(performance.now() - begun > 2 * STALL_MS, "slower than the limit");
  } finally {
    socket.destroy();
    await running.server.close();
  }
});
