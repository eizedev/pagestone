// The limits of the jobs (#32): each answers a new job past it with 429 and Retry-After, before
// its body is read, a PDF that finds no room or cannot be written fails its job, and a request
// that finds none creates no job.
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { request, type ClientRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { retryAfter } from "../../src/server/render-times.ts";
import {
  FAKE_PDF,
  linesOf,
  problemOf,
  started,
  TYPICAL_RENDER_MS,
  type Started,
} from "./helpers.ts";
import { conformsTo, type Document } from "./contract-helpers.ts";
import { create, holdPrints, until, type Status } from "./jobs-helpers.ts";
import { waitFor } from "../wait.ts";

/** A new job whose body is announced but never sent; `answer` settles once the server answers. */
function announced(running: Started): { sending: ClientRequest; answer: Promise<Response> } {
  const sending = request(new URL("/v1/jobs", running.server.url), {
    method: "POST",
    headers: { "content-type": "application/json", "content-length": "1000000" },
  });
  const answer = new Promise<Response>((resolve, reject) => {
    sending.on("response", (response) => {
      const headers = new Headers();
      for (const [name, value] of Object.entries(response.headers)) {
        if (typeof value === "string") headers.set(name, value);
      }
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => {
        resolve(
          new Response(Buffer.concat(chunks), { status: response.statusCode ?? 500, headers }),
        );
      });
    });
    // a request the test ends itself has no answer to wait for
    sending.on("error", (error) => {
      if (!sending.destroyed) reject(error);
    });
  });
  sending.flushHeaders();
  return { sending, answer };
}

/** Waits until `count` requests of new jobs reached the jobs and are counted while being read. */
const counted = (running: Started, count: number) =>
  waitFor(`${String(count)} job bodies being read`, () => running.routes.jobs.receiving === count);

test("a job whose body is being read counts against jobs.maxPerOwner, and the next is not read", async () => {
  const running = await started({ PAGESTONE_JOBS_MAX_PER_OWNER: "1" });
  try {
    const reading = announced(running);
    await counted(running, 1);
    // its body is never sent: only an answer before it is read can come
    const refused = announced(running);
    const answer = await refused.answer;
    refused.sending.destroy();
    assert.ok(Number(answer.headers.get("retry-after")) >= 1);
    assert.deepEqual(await problemOf(answer), [429, "server-busy"]);
    // a body that never came frees its place
    reading.sending.destroy();
    await waitFor(
      "a new job once the unsent body is gone",
      async () => (await create(running)).status === 202,
    );
  } finally {
    await running.server.close();
  }
});

test("the server reads as many job bodies at once as it renders and lets wait", async () => {
  const running = await started({
    PAGESTONE_LIMITS_CONCURRENCY_SLOTS: "1",
    PAGESTONE_LIMITS_CONCURRENCY_WAIT_LIST: "1",
  });
  const sent: ClientRequest[] = [];
  try {
    for (let i = 0; i < 2; i += 1) {
      sent.push(announced(running).sending);
      await counted(running, i + 1);
    }
    const refused = announced(running);
    sent.push(refused.sending);
    const answer = await refused.answer;
    assert.ok(Number(answer.headers.get("retry-after")) >= 1);
    assert.deepEqual(await problemOf(answer), [429, "server-busy"]);
  } finally {
    for (const sending of sent) sending.destroy();
    await running.server.close();
  }
});

test("a caller past jobs.maxPerOwner gets 429 with Retry-After", async () => {
  const running = await started({ PAGESTONE_JOBS_MAX_PER_OWNER: "1" });
  holdPrints(running.engine);
  try {
    assert.equal((await create(running)).status, 202);
    const refused = await create(running);
    assert.ok(Number(refused.headers.get("retry-after")) >= 1);
    assert.deepEqual(await problemOf(refused), [429, "server-busy"]);
  } finally {
    await running.server.close();
  }
});

test("a job past jobs.maxQueued gets 429 with Retry-After", async () => {
  const running = await started({ PAGESTONE_JOBS_MAX_QUEUED: "1" });
  holdPrints(running.engine);
  try {
    const first = (await (await create(running)).json()) as Status;
    await until(running, first.id, "running");
    assert.equal((await create(running)).status, 202);
    const refused = await create(running);
    // the waiting job starts once the one that runs is done: a render's time, not jobs.timeoutMs
    assert.equal(refused.headers.get("retry-after"), retryAfter(TYPICAL_RENDER_MS));
    assert.deepEqual(await problemOf(refused), [429, "server-busy"]);
  } finally {
    await running.server.close();
  }
});

test("a new job past jobs.maxStoredBytes gets 429 with Retry-After", async () => {
  const running = await started({ PAGESTONE_JOBS_MAX_STORED_BYTES: String(FAKE_PDF.byteLength) });
  try {
    const first = (await (await create(running)).json()) as Status;
    await until(running, first.id, "succeeded");
    const refused = await create(running);
    assert.ok(Number(refused.headers.get("retry-after")) >= 1);
    assert.deepEqual(await problemOf(refused), [429, "server-busy"]);
  } finally {
    await running.server.close();
  }
});

test("a PDF that would pass jobs.maxStoredBytes is not kept, and its job fails", async () => {
  const running = await started({
    PAGESTONE_JOBS_MAX_STORED_BYTES: String(FAKE_PDF.byteLength + 1),
  });
  const held = holdPrints(running.engine);
  try {
    const first = (await (await create(running)).json()) as Status;
    await held.printing();
    // created while the first runs: there is room for one PDF yet
    const second = (await (await create(running)).json()) as Status;
    held.finish();
    await until(running, first.id, "succeeded");
    await held.printing();
    held.finish();
    const failed = await until(running, second.id, "failed");
    assert.equal(failed.problem?.code, "jobs-store-full");
    assert.equal(failed.problem.status, 503);
  } finally {
    await running.server.close();
  }
});

test(
  "a PDF that cannot be written to jobs.dir is not kept, its job fails, and its line names why",
  // root writes into a folder without write permission, so the folder could not refuse it
  { skip: process.platform === "win32" || process.getuid?.() === 0 },
  async () => {
    const parent = mkdtempSync(join(tmpdir(), "pagestone-test-"));
    const dir = join(parent, "jobs");
    const running = await started({ PAGESTONE_JOBS_DIR: dir });
    const held = holdPrints(running.engine);
    try {
      const { id } = (await (await create(running)).json()) as Status;
      // the job has taken its request from the folder: now it takes no more files, as a full
      // disk would
      await held.printing();
      chmodSync(dir, 0o500);
      held.finish();
      const failed = await until(running, id, "failed");
      assert.equal(failed.problem?.code, "jobs-store-full");
      assert.equal(failed.problem.status, 503);
      assert.equal(Object.hasOwn(failed, "systemError"), false, "the caller gets no system code");
      // the operator's line names the system's code, and no path
      const line = await waitFor("the job's line", () =>
        linesOf(running).find((entry) => entry.event === "job"),
      );
      assert.equal(line["error"], "EACCES");
      assert.equal(running.stderr.includes(parent), false, "no line names the folder");
    } finally {
      // writable again first, so that the stop can remove what the server wrote there
      chmodSync(dir, 0o700);
      await running.server.close();
      rmSync(parent, { recursive: true, force: true });
    }
  },
);

test(
  "a new job whose request finds no room answers 503 as the OpenAPI document says",
  // root writes into a folder without write permission, so the folder could not refuse it
  { skip: process.platform === "win32" || process.getuid?.() === 0 },
  async () => {
    const parent = mkdtempSync(join(tmpdir(), "pagestone-test-"));
    const dir = join(parent, "jobs");
    const running = await started({ PAGESTONE_JOBS_DIR: dir });
    try {
      // a folder that takes no more files, as a full disk would
      chmodSync(dir, 0o500);
      const refused = await create(running);
      assert.deepEqual(await problemOf(refused.clone()), [503, "jobs-store-full"]);
      // the request's line names the system's code; the answer does not
      const line = await waitFor("the request's line", () =>
        linesOf(running).find((entry) => entry.route === "POST /v1/jobs"),
      );
      assert.equal(line["error"], "EACCES");
      assert.doesNotMatch(await refused.clone().text(), /EACCES/);
      assert.equal(running.stderr.includes(parent), false, "no line names the folder");
      const answer = await fetch(new URL("/v1/openapi.json", running.server.url));
      const document = (await answer.json()) as Document;
      await conformsTo(document, "post", "/v1/jobs", refused);
      const answers = document.paths["/v1/jobs"]?.post?.responses as
        Record<string, { description?: string }> | undefined;
      assert.match(answers?.["503"]?.description ?? "", /jobs-store-full/);
    } finally {
      // writable again first, so that the stop can remove what the server wrote there
      chmodSync(dir, 0o700);
      await running.server.close();
      rmSync(parent, { recursive: true, force: true });
    }
  },
);
