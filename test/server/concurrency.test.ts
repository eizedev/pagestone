// The slots over HTTP (#33): a request past the wait list, or one that could not finish in time,
// gets 429 with Retry-After at once, and the start's line says how many slots there are and why.
import assert from "node:assert/strict";
import { test } from "node:test";
import { retryAfter } from "../../src/server/render-times.ts";
import { invoice, postJson, problemOf, started, TYPICAL_RENDER_MS } from "./helpers.ts";
import { holdPrints } from "./jobs-helpers.ts";

/** A render request sent now; the answer settles when the server answers. */
const post = (running: Awaited<ReturnType<typeof started>>) =>
  postJson(running.server, "/v1/render", invoice());

test("a request past limits.concurrency.waitList gets 429 at once, the waiting ones their PDF", async () => {
  const running = await started({ PAGESTONE_LIMITS_CONCURRENCY_WAIT_LIST: "1" });
  const held = holdPrints(running.engine);
  try {
    const first = post(running);
    await held.printing();
    const second = post(running);
    // the second is read and waits for its turn before the third comes
    await new Promise((resolve) => setTimeout(resolve, 200));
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
