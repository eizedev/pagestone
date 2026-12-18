// The MCP endpoint under load and over time: a full wait list is a tool error with when to try
// again, a call its client cancels stops its render and frees the place, and a download link
// opens the PDF without a token until its job is removed.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { newToken, tokenHash } from "../../src/engine/index.ts";
import { call, httpClient } from "../mcp/client.ts";
import { FAKE_PDF, invoice, started } from "./helpers.ts";
import { holdPrints } from "./jobs-helpers.ts";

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
    for (let tries = 0; tries < 200 && !held.aborted(); tries += 1) await sleep(10);
    assert.equal(held.aborted(), true);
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
    const jobId = /report-(.+)\.pdf$/.exec(String(rendered.data?.["name"]))?.[1];
    assert.ok(jobId);
    const result = new URL(`/v1/jobs/${jobId}/result`, running.server.url);
    assert.equal((await fetch(result)).status, 401);
    assert.deepEqual((await call(client, "cancel_job", { jobId })).data, {
      id: jobId,
      done: "removed",
    });
    assert.equal((await fetch(uri)).status, 404);
  } finally {
    await client.close();
    await running.server.close();
  }
});
