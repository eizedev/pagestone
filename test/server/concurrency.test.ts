// The slots over HTTP (#33): a request past the wait list, or one that could not finish in time,
// gets 429 with Retry-After at once, a signed-in caller's share is its token's, and the start's
// line says how many slots there are and why.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { newToken, tokenHash } from "../../src/engine/index.ts";
import { retryAfter } from "../../src/server/render-times.ts";
import { invoice, postJson, problemOf, started, TYPICAL_RENDER_MS } from "./helpers.ts";
import { holdPrints } from "./jobs-helpers.ts";

/** A render request sent now, with `token` if given; the answer settles when the server answers. */
const post = (running: Awaited<ReturnType<typeof started>>, token?: string) =>
  token === undefined
    ? postJson(running.server, "/v1/render", invoice())
    : fetch(new URL("/v1/render", running.server.url), {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify(invoice()),
      });

/** Lets a request that was sent be read and join the wait list. */
const joined = () => new Promise((resolve) => setTimeout(resolve, 200));

test("a request past limits.concurrency.waitList gets 429 at once, the waiting ones their PDF", async () => {
  const running = await started({ PAGESTONE_LIMITS_CONCURRENCY_WAIT_LIST: "1" });
  const held = holdPrints(running.engine);
  try {
    const first = post(running);
    await held.printing();
    const second = post(running);
    // the second is read and waits for its turn before the third comes
    await joined();
    const refused = await post(running);
    assert.deepEqual(await problemOf(refused), [429, "server-busy"]);
    // two renders ahead of it, the one that runs and the one that waits
    assert.equal(refused.headers.get("retry-after"), retryAfter(2 * TYPICAL_RENDER_MS));
    held.finish();
    assert.equal((await first).status, 200);
    await held.printing();
    held.finish();
    assert.equal((await second).status, 200);
  } finally {
    await running.server.close();
  }
});

test("a request the wait list has no room for is refused before its body is sent", async () => {
  const running = await started({ PAGESTONE_LIMITS_CONCURRENCY_WAIT_LIST: "0" });
  const held = holdPrints(running.engine);
  try {
    const first = post(running);
    await held.printing();
    // a body announced but never sent: only an answer before it is read can come
    const answer = await new Promise<{ status: number; retryAfter: unknown }>((resolve, reject) => {
      const sending = request(new URL("/v1/render", running.server.url), {
        method: "POST",
        headers: { "content-type": "application/json", "content-length": "1000000" },
      });
      sending.on("response", (response) => {
        resolve({ status: response.statusCode ?? 0, retryAfter: response.headers["retry-after"] });
        response.resume();
        sending.destroy();
      });
      sending.on("error", reject);
      sending.flushHeaders();
    });
    assert.deepEqual(answer, { status: 429, retryAfter: retryAfter(TYPICAL_RENDER_MS) });
    held.finish();
    assert.equal((await first).status, 200);
  } finally {
    await running.server.close();
  }
});

test("a request whose wait and render would pass limits.jobTimeoutMs gets 429 at once", async () => {
  // before any render finished, a render is taken to last TYPICAL_RENDER_MS
  const limit = String(TYPICAL_RENDER_MS + TYPICAL_RENDER_MS / 2);
  const running = await started({ PAGESTONE_LIMITS_JOB_TIMEOUT_MS: limit });
  const held = holdPrints(running.engine);
  try {
    const first = post(running);
    await held.printing();
    const begun = performance.now();
    const refused = await post(running);
    assert.ok(performance.now() - begun < 1000, "refused without waiting");
    assert.deepEqual(await problemOf(refused), [429, "server-busy"]);
    assert.equal(refused.headers.get("retry-after"), retryAfter(TYPICAL_RENDER_MS));
    held.finish();
    assert.equal((await first).status, 200);
  } finally {
    await running.server.close();
  }
});

test("a signed-in caller's share of the wait list is its token's, not its address's", async () => {
  const folder = mkdtempSync(join(tmpdir(), "pagestone-concurrency-"));
  const [first, second] = [newToken(), newToken()];
  const entry = (name: string, token: string) => ({
    name,
    sha256: tokenHash(token).toString("base64url"),
    scopes: ["render"],
  });
  const config = join(folder, "config.json");
  writeFileSync(
    config,
    JSON.stringify({ auth: { tokens: [entry("a", first), entry("b", second)] } }),
  );
  const running = await started({
    PAGESTONE_CONFIG: config,
    PAGESTONE_LIMITS_CONCURRENCY_WAIT_PER_CALLER: "1",
  });
  const held = holdPrints(running.engine);
  try {
    const answers = [post(running, first)];
    await held.printing();
    answers.push(post(running, first));
    await joined();
    // the first token's share is taken; the second, from the same address, still may wait
    assert.deepEqual(await problemOf(await post(running, first)), [429, "server-busy"]);
    answers.push(post(running, second));
    await joined();
    for (const [index, answer] of answers.entries()) {
      if (index > 0) await held.printing();
      held.finish();
      assert.equal((await answer).status, 200);
    }
  } finally {
    await running.server.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

test("the start's line names the slots, where their number came from, and the wait list", async () => {
  const running = await started({ PAGESTONE_LIMITS_CONCURRENCY_SLOTS: "3" });
  try {
    const line = running.stderr.split("\n").find((text) => text.includes('"msg":"started"'));
    assert.ok(line !== undefined, running.stderr);
    const fields = JSON.parse(line) as Record<string, unknown>;
    assert.deepEqual([fields.slots, fields.slotsFrom, fields.waitList], [3, "setting", 4]);
  } finally {
    await running.server.close();
  }
});
