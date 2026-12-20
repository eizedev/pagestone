// The MCP endpoint under load and over time: a full wait list is a tool error with when to try
// again, requests past what the endpoint holds get 429 unread, a render counts against the
// caller's jobs before it starts, a call its client cancels stops its render and frees the place,
// and a download link opens the PDF without a token until its job is removed.
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { newToken, tokenHash } from "../../src/engine/index.ts";
import { call, httpClient } from "../mcp/client.ts";
import { heldRequests } from "../../src/server/mcp/route.ts";
import { FAKE_PDF, invoice, linesOf, started, waiting } from "./helpers.ts";
import { holdPrints } from "./jobs-helpers.ts";
import { waitFor } from "../wait.ts";

const folder = mkdtempSync(join(tmpdir(), "pagestone-mcp-limits-"));
after(() => {
  rmSync(folder, { recursive: true, force: true });
});

test("answers a full wait list with server-busy and retryAfterSeconds", async () => {
  const busy = await started({ PAGESTONE_LIMITS_CONCURRENCY_WAIT_LIST: "0" });
  const held = holdPrints(busy.engine);
  const client = await httpClient(new URL("/mcp", busy.server.url), "modern");
  try {
    const first = call(client, "render_report", { request: invoice() });
    await held.printing();
    const refused = await call(client, "render_report", { request: invoice() });
    assert.equal(refused.isError, true);
    assert.ok(refused.data);
    assert.equal(refused.data["code"], "server-busy");
    assert.equal(typeof refused.data["retryAfterSeconds"], "number");
    held.finish();
    assert.equal((await first).isError, false);
  } finally {
    await client.close();
    await busy.server.close();
  }
});

test("logs the tool of a call and a failed call's code at warn, and nothing of the request", async () => {
  const running = await started({ PAGESTONE_LOG_FORMAT: "json" });
  const client = await httpClient(new URL("/mcp", running.server.url), "modern");
  try {
    await call(client, "get_schema", { document: "request" });
    await call(client, "validate_report", { request: { report: "secret-title" } });
    await call(client, "get_schema", { document: "report", block: "no-such-block" });
    const job = await call(client, "start_job", { request: invoice() });
    const jobId = String(job.data?.["jobId"]);
    // a call's line comes once its answer's connection closes
    const calls = await waitFor("a line for each of the four calls", () => {
      const lines = linesOf(running).filter((line) => line.tool !== undefined);
      return lines.length === 4 && lines;
    });
    assert.deepEqual(
      calls.map(({ tool, outcome, code, level }) => ({ tool, outcome, code, level })),
      [
        { tool: "get_schema", outcome: "ok", code: undefined, level: "info" },
        // at warn, as the same problem over REST, so log.level warn keeps it
        { tool: "validate_report", outcome: "error", code: "request-invalid", level: "warn" },
        // a code without a status over REST is a failure still
        { tool: "get_schema", outcome: "error", code: "schema-block-unknown", level: "warn" },
        { tool: "start_job", outcome: "ok", code: undefined, level: "info" },
      ],
    );
    assert.equal(calls[3]?.jobId, jobId);
    assert.ok(!running.stderr.includes("secret-title"));
    assert.ok(!running.stderr.includes("no-such-block"));
  } finally {
    await client.close();
    await running.server.close();
  }
});

test("refuses a request past those it holds with 429, before reading its body", async () => {
  const busy = await started({ PAGESTONE_LIMITS_CONCURRENCY_WAIT_LIST: "0" });
  const held = holdPrints(busy.engine);
  const client = await httpClient(new URL("/mcp", busy.server.url), "modern");
  // a body that never ends holds the endpoint's one place past the render
  const slow = request(new URL("/mcp", busy.server.url), {
    method: "POST",
    headers: { "content-type": "application/json" },
  });
  slow.on("error", () => undefined);
  try {
    const first = call(client, "render_report", { request: invoice() });
    await held.printing();
    slow.write("{");
    // the render's call and the body that never ends
    await waitFor("the endpoint holds two requests", () => heldRequests(busy.routes) === 2);
    const refused = await fetch(new URL("/mcp", busy.server.url), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(refused.status, 429);
    assert.ok(Number(refused.headers.get("retry-after")) >= 1);
    assert.equal(((await refused.json()) as { code: string }).code, "server-busy");
    held.finish();
    assert.equal((await first).isError, false);
  } finally {
    slow.destroy();
    await client.close();
    await busy.server.close();
  }
});

test("counts a render against the caller's linked PDFs before it starts, apart from its jobs", async () => {
  const running = await started({
    PAGESTONE_JOBS_MAX_LINKED_PER_OWNER: "1",
    PAGESTONE_JOBS_MAX_PER_OWNER: "1",
    PAGESTONE_JOBS_TTL_MS: String(2 * 60 * 60 * 1000),
  });
  let prints = 0;
  running.engine.print = () => {
    prints += 1;
    return Promise.resolve(FAKE_PDF);
  };
  const client = await httpClient(new URL("/mcp", running.server.url), "modern");
  try {
    const kept = await call(client, "render_report", { request: invoice() });
    const jobId = String(kept.data?.["jobId"]);
    assert.equal(kept.data?.["name"], `report-${jobId}.pdf`);
    const refused = await call(client, "render_report", { request: invoice() });
    assert.equal(refused.data?.["code"], "server-busy", refused.text);
    assert.equal(prints, 1, "a refused render does not print");
    // kept for its link's hour, not jobs.ttlMs, and not one of the jobs.maxPerOwner jobs
    const left = Date.parse(String(kept.data["expiresAt"])) - Date.now();
    assert.ok(left > 59 * 60 * 1000 && left <= 60 * 60 * 1000, String(left));
    assert.equal((await call(client, "start_job", { request: invoice() })).isError, false);
    // the job from start_job fills jobs.maxPerOwner, yet a render goes on once its PDF is removed
    assert.equal((await call(client, "cancel_job", { jobId })).data?.["done"], "removed");
    assert.equal((await call(client, "render_report", { request: invoice() })).isError, false);
  } finally {
    await client.close();
    await running.server.close();
  }
});

test("leaves no job when the stored PDFs have no room for a render's PDF", async () => {
  const running = await started({
    PAGESTONE_JOBS_MAX_LINKED_PER_OWNER: "1",
    PAGESTONE_JOBS_MAX_STORED_BYTES: "4",
  });
  const client = await httpClient(new URL("/mcp", running.server.url), "modern");
  try {
    for (const attempt of [1, 2]) {
      const refused = await call(client, "render_report", { request: invoice() });
      assert.equal(
        refused.data?.["code"],
        "jobs-store-full",
        `${String(attempt)}: ${refused.text}`,
      );
    }
  } finally {
    await client.close();
    await running.server.close();
  }
});

test(
  "a render whose PDF jobs.dir does not take answers jobs-store-full, and its line names why",
  // root writes into a folder without write permission, so the folder could not refuse it
  { skip: process.platform === "win32" || process.getuid?.() === 0 },
  async () => {
    const parent = mkdtempSync(join(tmpdir(), "pagestone-test-"));
    const dir = join(parent, "jobs");
    const running = await started({ PAGESTONE_JOBS_DIR: dir });
    const client = await httpClient(new URL("/mcp", running.server.url), "modern");
    try {
      // a folder that takes no more files, as a full disk would
      chmodSync(dir, 0o500);
      const refused = await call(client, "render_report", { request: invoice() });
      assert.equal(refused.data?.["code"], "jobs-store-full", refused.text);
      assert.doesNotMatch(refused.text, /EACCES/);
      const line = await waitFor("the tool call's line", () =>
        linesOf(running).find((entry) => entry.tool === "render_report"),
      );
      assert.equal(line["error"], "EACCES");
      assert.equal(running.stderr.includes(parent), false, "no line names the folder");
    } finally {
      // writable again first, so that the stop can remove what the server wrote there
      chmodSync(dir, 0o700);
      await client.close();
      await running.server.close();
      rmSync(parent, { recursive: true, force: true });
    }
  },
);

test("answers subscriptions/listen with an error instead of a stream that stays open", async () => {
  const running = await started();
  try {
    const answer = await fetch(new URL("/mcp", running.server.url), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2026-07-28",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "subscriptions/listen", params: {} }),
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(answer.status, 200);
    const reply = (await answer.json()) as { id: number; error: { code: number } };
    assert.equal(reply.id, 7);
    assert.equal(reply.error.code, -32601);
    const listen = (body: string) =>
      fetch(new URL("/mcp", running.server.url), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2026-07-28",
        },
        body: Buffer.from(body, "latin1"),
        signal: AbortSignal.timeout(5000),
      });
    // a byte that is not UTF-8 must not make the check read other JSON than the SDK
    const hidden = await listen(
      '{"jsonrpc":"2.0","id":1,"method":"subscriptions/listen","params":{"x":"\xff"}}',
    );
    assert.equal(hidden.status, 400);
    assert.equal(((await hidden.json()) as { code: string }).code, "request-syntax");
    const notification = await listen(
      '{"jsonrpc":"2.0","method":"subscriptions/listen","params":{}}',
    );
    assert.equal(notification.status, 202);
  } finally {
    await running.server.close();
  }
});

test("cancels only the first of two calls with one id from one caller", async () => {
  const running = await started();
  const held = holdPrints(running.engine);
  const url = new URL("/mcp", running.server.url);
  const [first, second] = [await httpClient(url, "legacy"), await httpClient(url, "legacy")];
  try {
    const controller = new AbortController();
    const cancelled = first
      .callTool(
        { name: "render_report", arguments: { request: invoice() } },
        { signal: controller.signal },
      )
      .catch((error: unknown) => error);
    await held.printing();
    // the same JSON-RPC id from another client of the same caller, waiting for the one place
    const waitingCall = call(second, "render_report", { request: invoice() });
    await waiting(running, 1);
    controller.abort();
    await cancelled;
    await waitFor("the first call's render stopped", () => held.aborted());
    running.engine.print = () => Promise.resolve(FAKE_PDF);
    const done = await waitingCall;
    assert.equal(done.isError, false, done.text);
  } finally {
    await first.close();
    await second.close();
    await running.server.close();
  }
});

test("stops the render of a call its client cancels, and frees its place", async () => {
  const running = await started();
  const held = holdPrints(running.engine);
  const client = await httpClient(new URL("/mcp", running.server.url), "legacy");
  try {
    const controller = new AbortController();
    const cancelled = client
      .callTool(
        { name: "render_report", arguments: { request: invoice() } },
        { signal: controller.signal },
      )
      .catch((error: unknown) => error);
    await held.printing();
    controller.abort();
    await cancelled;
    await waitFor("the cancelled call's render stopped", () => held.aborted());
    // the one place is free again: the next render prints at once
    running.engine.print = () => Promise.resolve(FAKE_PDF);
    assert.equal((await call(client, "render_report", { request: invoice() })).isError, false);
  } finally {
    await client.close();
    await running.server.close();
  }
});

test("opens a PDF by its link without a token, until its job is removed", async () => {
  const token = newToken();
  const config = join(folder, "tokens.json");
  const entry = {
    name: "model",
    sha256: tokenHash(token).toString("base64url"),
    scopes: ["render"],
  };
  writeFileSync(config, JSON.stringify({ auth: { tokens: [entry] } }));
  const running = await started({ PAGESTONE_CONFIG: config });
  const client = await httpClient(new URL("/mcp", running.server.url), "modern", {
    authorization: `Bearer ${token}`,
  });
  try {
    const rendered = await call(client, "render_report", { request: invoice() });
    const uri = String(rendered.data?.["uri"]);
    assert.equal((await fetch(uri)).status, 200);
    const jobId = String(rendered.data?.["jobId"]);
    const result = new URL(`/v1/jobs/${jobId}/result`, running.server.url);
    assert.equal((await fetch(result)).status, 401);
    assert.deepEqual((await call(client, "cancel_job", { jobId })).data, {
      jobId,
      done: "removed",
    });
    assert.equal((await fetch(uri)).status, 404);
  } finally {
    await client.close();
    await running.server.close();
  }
});
