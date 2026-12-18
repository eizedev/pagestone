// The routes of the jobs (#32): a job is created from a checked request, renders without a
// waiting connection, keeps its PDF until it expires, and can be cancelled or removed.
import assert from "node:assert/strict";
import { existsSync, fstatSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PdfEngineError } from "../../src/engine/index.ts";
import { FAKE_PDF, invoice, postJson, problemOf, started } from "./helpers.ts";
import { create, holdPrints, status, until, type Status } from "./jobs-helpers.ts";

test("a job renders the request and keeps its PDF for its owner", async () => {
  const running = await started({ PAGESTONE_JOBS_TTL_MS: "60000" });
  try {
    const answer = await create(running);
    assert.equal(answer.status, 202);
    const created = (await answer.json()) as Status;
    assert.match(created.id, /^[A-Za-z0-9_-]{22}$/);
    assert.equal(answer.headers.get("location"), `/v1/jobs/${created.id}`);
    assert.equal(answer.headers.get("cache-control"), "no-store");
    const done = await until(running, created.id, "succeeded");
    assert.equal(done.result?.bytes, FAKE_PDF.byteLength);
    const finished = Date.parse(done.finishedAt ?? "");
    assert.equal(Date.parse(done.expiresAt ?? "") - finished, 60_000);
    assert.ok(Date.parse(done.startedAt ?? "") >= Date.parse(done.createdAt));
    assert.equal((await status(running, created.id)).headers.get("retry-after"), null);
    for (let fetches = 0; fetches < 2; fetches += 1) {
      const pdf = await fetch(new URL(`/v1/jobs/${created.id}/result`, running.server.url));
      assert.equal(pdf.status, 200);
      assert.equal(pdf.headers.get("content-type"), "application/pdf");
      assert.deepEqual(new Uint8Array(await pdf.arrayBuffer()), FAKE_PDF);
    }
  } finally {
    await running.server.close();
  }
});

test("an invalid request creates no job", async () => {
  const running = await started({ PAGESTONE_JOBS_MAX_PER_OWNER: "1" });
  try {
    assert.deepEqual(await problemOf(await postJson(running.server, "/v1/jobs", {})), [
      422,
      "request-invalid",
    ]);
    // the one job the caller may hold is still free
    assert.equal((await create(running)).status, 202);
  } finally {
    await running.server.close();
  }
});

test("a job that runs says so, with Retry-After, and has no PDF yet", async () => {
  const running = await started();
  const held = holdPrints(running.engine);
  try {
    const { id } = (await (await create(running)).json()) as Status;
    await held.printing();
    assert.ok(Number((await status(running, id)).headers.get("retry-after")) >= 1);
    const early = await fetch(new URL(`/v1/jobs/${id}/result`, running.server.url));
    assert.deepEqual(await problemOf(early), [409, "job-not-finished"]);
    held.finish();
    await until(running, id, "succeeded");
  } finally {
    await running.server.close();
  }
});

test("DELETE cancels a job that runs and stops its render", async () => {
  const running = await started();
  const held = holdPrints(running.engine);
  try {
    const { id } = (await (await create(running)).json()) as Status;
    await held.printing();
    const gone = await fetch(new URL(`/v1/jobs/${id}`, running.server.url), { method: "DELETE" });
    assert.equal(gone.status, 204);
    const cancelled = await until(running, id, "cancelled");
    assert.ok(held.aborted());
    assert.equal(cancelled.result, undefined);
    const pdf = await fetch(new URL(`/v1/jobs/${id}/result`, running.server.url));
    assert.deepEqual(await problemOf(pdf), [409, "job-no-result"]);
  } finally {
    await running.server.close();
  }
});

test("DELETE cancels a job that waits, which never renders", async () => {
  const running = await started();
  const held = holdPrints(running.engine);
  let prints = 0;
  const print = running.engine.print;
  running.engine.print = (html, job) => {
    prints += 1;
    return print(html, job);
  };
  try {
    const first = (await (await create(running)).json()) as Status;
    await held.printing();
    const { id } = (await (await create(running)).json()) as Status;
    assert.equal(((await (await status(running, id)).json()) as Status).state, "queued");
    const gone = await fetch(new URL(`/v1/jobs/${id}`, running.server.url), { method: "DELETE" });
    assert.equal(gone.status, 204);
    const cancelled = await until(running, id, "cancelled");
    assert.equal(cancelled.startedAt, undefined);
    held.finish();
    await until(running, first.id, "succeeded");
    assert.equal(prints, 1);
  } finally {
    await running.server.close();
  }
});

test("DELETE removes a finished job with its PDF", async () => {
  const running = await started();
  try {
    const { id } = (await (await create(running)).json()) as Status;
    await until(running, id, "succeeded");
    const url = new URL(`/v1/jobs/${id}`, running.server.url);
    assert.equal((await fetch(url, { method: "DELETE" })).status, 204);
    assert.deepEqual(await problemOf(await fetch(url)), [404, "job-not-found"]);
  } finally {
    await running.server.close();
  }
});

/** This process's open file descriptors on `path`, read from /dev/fd as Linux and macOS have it. */
function openOn(path: string): number[] {
  const { dev, ino } = statSync(path);
  return readdirSync("/dev/fd")
    .map(Number)
    .filter((fd) => {
      try {
        const opened = fstatSync(fd);
        return opened.dev === dev && opened.ino === ino;
      } catch {
        return false; // the descriptor readdir read the list with, closed since
      }
    });
}

/** Waits until `holds` is true, asked every few milliseconds. */
async function untilTrue(what: string, holds: () => boolean): Promise<void> {
  for (let tries = 0; tries < 200; tries += 1) {
    if (holds()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`never: ${what}`);
}

test(
  "a download the caller aborts closes the job's PDF file",
  { skip: process.platform === "win32" && "Windows has no /dev/fd to count open files with" },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "pagestone-jobs-test-"));
    const running = await started({ PAGESTONE_JOBS_DIR: dir });
    // larger than the socket's buffers, so the server is still writing when the caller leaves
    const big = new Uint8Array(64 * 1024 * 1024);
    big.set(FAKE_PDF);
    running.engine.print = () => Promise.resolve(big);
    try {
      const { id } = (await (await create(running)).json()) as Status;
      await until(running, id, "succeeded");
      const pdf = join(dir, `${id}.pdf`);
      const url = new URL(`/v1/jobs/${id}/result`, running.server.url);
      const caller = request(url);
      caller.on("error", () => undefined);
      const answered = new Promise<void>((resolve) => {
        caller.on("response", () => {
          resolve();
        });
      });
      caller.end();
      await answered;
      await untilTrue("the server opened the PDF", () => openOn(pdf).length > 0);
      caller.destroy();
      await untilTrue("the server closed the PDF", () => openOn(pdf).length === 0);
    } finally {
      await running.server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test("a job that fails keeps the problem /v1/render would answer with", async () => {
  const running = await started();
  running.engine.print = () => Promise.reject(new PdfEngineError("crash", "Crashed."));
  try {
    const { id } = (await (await create(running)).json()) as Status;
    const failed = await until(running, id, "failed");
    assert.equal(failed.problem?.code, "crash");
    assert.equal(failed.problem.status, 503);
    assert.ok(failed.expiresAt !== undefined);
  } finally {
    await running.server.close();
  }
});

test("a job that does not exist answers 404 on every route", async () => {
  const running = await started();
  try {
    for (const [path, method] of [
      ["/v1/jobs/AAAAAAAAAAAAAAAAAAAAAA", "GET"],
      ["/v1/jobs/AAAAAAAAAAAAAAAAAAAAAA/result", "GET"],
      ["/v1/jobs/AAAAAAAAAAAAAAAAAAAAAA", "DELETE"],
      ["/v1/jobs/x", "GET"],
    ] as const) {
      const answer = await fetch(new URL(path, running.server.url), { method });
      assert.deepEqual(await problemOf(answer), [404, "job-not-found"], `${method} ${path}`);
    }
  } finally {
    await running.server.close();
  }
});

test("a job past its time to live answers 404 and its PDF is gone", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-jobs-test-"));
  const running = await started({ PAGESTONE_JOBS_TTL_MS: "100", PAGESTONE_JOBS_DIR: dir });
  try {
    const { id } = (await (await create(running)).json()) as Status;
    await until(running, id, "succeeded");
    assert.ok(existsSync(join(dir, `${id}.pdf`)));
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.deepEqual(await problemOf(await status(running, id)), [404, "job-not-found"]);
    // the sweep runs each second at most, and before every new job
    assert.equal((await create(running)).status, 202);
    assert.ok(!existsSync(join(dir, `${id}.pdf`)));
  } finally {
    await running.server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a synchronous render past its limit points to the jobs", async () => {
  const running = await started({ PAGESTONE_LIMITS_JOB_TIMEOUT_MS: "50" });
  holdPrints(running.engine);
  try {
    const answer = await postJson(running.server, "/v1/render", invoice());
    const body = (await answer.json()) as { code: string; hint: string; status: number };
    assert.deepEqual([body.status, body.code], [422, "job-timeout"]);
    assert.match(body.hint, /\/v1\/jobs/);
  } finally {
    await running.server.close();
  }
});
