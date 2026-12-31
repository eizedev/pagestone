// Callers who leave while the server still works for them (src/server/closed.ts): what they took stays
// taken until the work ends, on every interface, and is there again after it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { heldRequests } from "../../../src/server/mcp/route.ts";
import { rendersHeld } from "../../../src/server/reading.ts";
import { NAMED } from "../../engine/reports/own.ts";
import { waitFor } from "../../wait.ts";
import { linesOf } from "../helpers.ts";
import { said, titled, uploading, type Uploading } from "./own.ts";

/** Holds the end of `method` of `target` until open(), and counts the calls that wait there. */
function gate<K extends string>(
  target: Record<K, (...args: never[]) => Promise<unknown>>,
  method: K,
) {
  const work = target[method].bind(target) as (...args: unknown[]) => Promise<unknown>;
  const state = { waiting: 0 };
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => (open = resolve));
  target[method] = async (...args: unknown[]) => {
    const value = await work(...args);
    state.waiting += 1;
    await opened;
    return value;
  };
  return {
    state,
    open: () => {
      open();
    },
  };
}

/** Sends `count` requests of bob's, has each leave once `arrived` says so, and waits for their log lines. */
async function leaving(
  server: Uploading,
  [method, path, body]: readonly [string, string, unknown?],
  count: number,
  arrived: () => boolean,
) {
  const left = new AbortController();
  const all = Array.from({ length: count }, () =>
    fetch(new URL(path, server.server.url), {
      method,
      signal: left.signal,
      headers: {
        ...server.signedIn("bob"),
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    }).catch(() => undefined),
  );
  await waitFor("the requests to be at work", arrived);
  left.abort();
  await Promise.all(all);
  await waitFor(
    "the server to see them gone",
    () => linesOf(server).filter(({ reason }) => reason === "gone").length >= count,
  );
}

const toolCall = (name: string, args: object) => ({
  jsonrpc: "2.0",
  id: 1,
  method: "tools/call",
  params: { name, arguments: args },
});

for (const [kind, request] of [
  ["a file over REST", ["GET", "/v1/reports/ours"]],
  ["a file over MCP", ["POST", "/mcp", toolCall("get_report", { name: "ours" })]],
] as const) {
  test(`who leaves while the server reads ${kind} keeps their places until it has`, async (t) => {
    const server = await uploading(t);
    await server.as("alice", "POST", "/v1/reports?name=ours&shared=true", titled("Shared"));
    const { uploads } = server.routes;
    assert.ok(uploads);
    const { state, open } = gate(uploads.changes, "read");
    await leaving(server, request, 4, () => state.waiting === 4);
    const list = () => said(server.as("bob", "GET", "/v1/reports"));
    assert.deepEqual(await list(), [429, "server-busy"]);
    assert.equal(heldRequests(server.routes), request[1] === "/mcp" ? 4 : 0);
    open();
    await waitFor("the places to be free", async () => (await list())[0] === 200);
    assert.equal(heldRequests(server.routes), 0);
  });
}

test("who leaves while the server reads the report of their render still counts", async (t) => {
  const server = await uploading(t);
  await server.as("alice", "POST", "/v1/reports?name=ours&shared=true", titled("Shared"));
  const { state, open } = gate(server.routes.reports, "settingsFor");
  const render = ["POST", "/v1/render", { ...NAMED, report: "ours" }] as const;
  await leaving(server, render, 1, () => state.waiting === 1);
  assert.equal(rendersHeld(server.routes).total, 1);
  open();
  await waitFor("the render to end", () => rendersHeld(server.routes).total === 0);
});

test("who leaves the queue over MCP is in the log as gone, not as an error of the server", async (t) => {
  const server = await uploading(t);
  await server.as("alice", "POST", "/v1/reports?name=ours&shared=true", titled("Shared"));
  const { uploads } = server.routes;
  assert.ok(uploads);
  const { state, open } = gate(uploads.changes, "read");
  const people = ["alice", "carol", "dave", "ci"] as const;
  const reads = people.flatMap((person) =>
    Array.from({ length: 4 }, () => server.as(person, "GET", "/v1/reports/ours")),
  );
  await waitFor("all places to be taken", () => state.waiting === 16);
  const call = ["POST", "/mcp", toolCall("list_reports", {})] as const;
  await leaving(server, call, 1, () => heldRequests(server.routes) === 1);
  await waitFor("the call to end", () => heldRequests(server.routes) === 0);
  open();
  for (const answer of await Promise.all(reads)) assert.equal(answer.status, 200);
  const [line] = linesOf(server).filter(({ reason }) => reason === "gone");
  assert.deepEqual(
    [line?.["tool"], line?.["level"], line?.["code"]],
    ["list_reports", "warn", undefined],
  );
  assert.doesNotMatch(server.stderr, /internal-error/);
});
