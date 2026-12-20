// The slots over HTTP (#33): a request past the wait list, or one that could not finish in time,
// gets 429 with Retry-After at once, one whose wait ran past the time limit job-timeout, a
// signed-in caller's share is its token's, the render routes read no more bodies at once than the
// server renders and lets wait, and the start's line says how many slots there are and why. A
// check (/v1/validate) takes its turn as a render does (#325).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request, type ClientRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { newToken, tokenHash } from "../../src/engine/index.ts";
import { retryAfter } from "../../src/server/render-times.ts";
import { rendersHeld } from "../../src/server/reading.ts";
import {
  announced,
  invoice,
  postJson,
  problemOf,
  started,
  TYPICAL_RENDER_MS,
  waiting,
} from "./helpers.ts";
import { waitFor } from "../wait.ts";
import { holdPrints } from "./jobs-helpers.ts";

/** The routes that take a turn in the wait list: a render, and a check. */
const IN_TURN = ["/v1/render", "/v1/validate"] as const;

/** A render request sent now, with `token` if given; the answer settles when the server answers. */
const post = (running: Awaited<ReturnType<typeof started>>, token?: string) =>
  token === undefined
    ? postJson(running.server, "/v1/render", invoice())
    : fetch(new URL("/v1/render", running.server.url), {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify(invoice()),
      });

for (const path of IN_TURN) {
  test(`${path} past limits.concurrency.waitList gets 429 at once, the waiting one its answer`, async () => {
    const running = await started({ PAGESTONE_LIMITS_CONCURRENCY_WAIT_LIST: "1" });
    const held = holdPrints(running.engine);
    try {
      const first = post(running);
      await held.printing();
      const second = postJson(running.server, path, invoice());
      // the second is read and waits for its turn before the third comes
      await waiting(running, 1);
      const refused = await postJson(running.server, path, invoice());
      assert.deepEqual(await problemOf(refused), [429, "server-busy"]);
      // two ahead of it, the render that runs and the request that waits
      assert.equal(refused.headers.get("retry-after"), retryAfter(2 * TYPICAL_RENDER_MS));
      held.finish();
      assert.equal((await first).status, 200);
      if (path === "/v1/render") {
        await held.printing();
        held.finish();
      }
      assert.equal((await second).status, 200);
    } finally {
      await running.server.close();
    }
  });
}

for (const path of IN_TURN) {
  test(`${path} the wait list has no room for is refused before its body is sent`, async () => {
    const running = await started({ PAGESTONE_LIMITS_CONCURRENCY_WAIT_LIST: "0" });
    const held = holdPrints(running.engine);
    try {
      const first = post(running);
      await held.printing();
      // a body announced but never sent: only an answer before it is read can come
      const answer = await new Promise<{ status: number; retryAfter: unknown }>(
        (resolve, reject) => {
          const sending = request(new URL(path, running.server.url), {
            method: "POST",
            headers: { "content-type": "application/json", "content-length": "1000000" },
          });
          sending.on("response", (response) => {
            resolve({
              status: response.statusCode ?? 0,
              retryAfter: response.headers["retry-after"],
            });
            response.resume();
            sending.destroy();
          });
          sending.on("error", reject);
          sending.flushHeaders();
        },
      );
      assert.deepEqual(answer, { status: 429, retryAfter: retryAfter(TYPICAL_RENDER_MS) });
      held.finish();
      assert.equal((await first).status, 200);
    } finally {
      await running.server.close();
    }
  });
}

test("the render routes read as many bodies at once as the server renders and lets wait", async () => {
  // the slot is free and nobody waits, so only the bodies being read hold the server's memory
  const running = await started({
    PAGESTONE_LIMITS_CONCURRENCY_SLOTS: "1",
    PAGESTONE_LIMITS_CONCURRENCY_WAIT_LIST: "1",
  });
  const sent: ClientRequest[] = [];
  try {
    // a render and a check share the bound
    for (const [index, path] of IN_TURN.entries()) {
      sent.push(announced(running, path).sending);
      await waitFor(
        `${String(index + 1)} bodies held`,
        () => rendersHeld(running.routes).total === index + 1,
      );
    }
    for (const path of IN_TURN) {
      const refused = announced(running, path);
      sent.push(refused.sending);
      const answer = await refused.answer;
      assert.ok(Number(answer.headers.get("retry-after")) >= 1);
      assert.deepEqual(await problemOf(answer), [429, "server-busy"]);
    }
    // a body that never came frees its place
    for (const sending of sent) sending.destroy();
    await waitFor("no body held", () => rendersHeld(running.routes).total === 0);
    // an answered request frees its place too
    assert.equal((await postJson(running.server, "/v1/render", invoice())).status, 200);
    await waitFor("no body held after the answer", () => rendersHeld(running.routes).total === 0);
  } finally {
    for (const sending of sent) sending.destroy();
    await running.server.close();
  }
});

for (const path of IN_TURN) {
  test(`${path} whose wait and render would pass limits.jobTimeoutMs gets 429 at once`, async () => {
    // before any render finished, a render is taken to last TYPICAL_RENDER_MS
    const limit = String(TYPICAL_RENDER_MS + TYPICAL_RENDER_MS / 2);
    const running = await started({ PAGESTONE_LIMITS_JOB_TIMEOUT_MS: limit });
    const held = holdPrints(running.engine);
    try {
      const first = post(running);
      await held.printing();
      const begun = performance.now();
      const refused = await postJson(running.server, path, invoice());
      assert.ok(performance.now() - begun < 1000, "refused without waiting");
      assert.deepEqual(await problemOf(refused), [429, "server-busy"]);
      assert.equal(refused.headers.get("retry-after"), retryAfter(TYPICAL_RENDER_MS));
      held.finish();
      assert.equal((await first).status, 200);
    } finally {
      await running.server.close();
    }
  });

  test(`${path} whose wait for its turn runs past limits.jobTimeoutMs gets job-timeout`, async () => {
    // a job holds the slot: it renders within jobs.timeoutMs, past the time limit of a request
    // that waits behind it, which is admitted, as one render ahead and a mean render fit
    const limit = 2 * TYPICAL_RENDER_MS + 500;
    const running = await started({ PAGESTONE_LIMITS_JOB_TIMEOUT_MS: String(limit) });
    const held = holdPrints(running.engine);
    try {
      assert.equal((await postJson(running.server, "/v1/jobs", invoice())).status, 202);
      await held.printing();
      const begun = performance.now();
      const waited = await postJson(running.server, path, invoice());
      const body = (await waited.json()) as { code: string; detail: string; hint: string };
      assert.deepEqual([waited.status, body.code], [422, "job-timeout"]);
      assert.match(body.detail, /while waiting for its turn/);
      // a render may go to a job, a check has none to go to
      const hints = {
        "/v1/render":
          "Render a smaller report, or ask the operator to raise limits.jobTimeoutMs. Or send the request to /v1/jobs: a job renders without a waiting connection, within jobs.timeoutMs.",
        "/v1/validate": "Check a smaller report, or ask the operator to raise limits.jobTimeoutMs.",
      };
      assert.equal(body.hint, hints[path]);
      assert.ok(performance.now() - begun >= limit - 50, "answered once the limit passed");
      held.finish();
    } finally {
      await running.server.close();
    }
  });
}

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
    await waiting(running, 1);
    // the first token's share is taken; the second, from the same address, still may wait
    assert.deepEqual(await problemOf(await post(running, first)), [429, "server-busy"]);
    answers.push(post(running, second));
    await waiting(running, 2);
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
