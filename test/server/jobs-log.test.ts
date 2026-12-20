// What the server logs of its jobs (docs/reference/operations.md#events): the request that
// created or reached a job carries its jobId, a finished job writes a `job` line, and no line
// holds anything of the request or an id a caller sent that names no job of theirs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PdfEngineError } from "../../src/engine/index.ts";
import { waitFor } from "../wait.ts";
import { invoice, linesOf, linesUntilNow, started, type Started } from "./helpers.ts";
import { create, holdPrints, until, type Status } from "./jobs-helpers.ts";

/** The `job` lines once `count` finished jobs wrote theirs, which follows the job's new state. */
const jobLines = (running: Started, count: number) =>
  waitFor(`${String(count)} job lines`, () => {
    const lines = linesOf(running).filter((line) => line.event === "job");
    return lines.length >= count && lines;
  });

test("a job's requests and its end are logged with its id and nothing of the request", async () => {
  const running = await started({ PAGESTONE_LOG_FORMAT: "json" });
  try {
    const answer = await create(running);
    const { id } = (await answer.json()) as Status;
    await until(running, id, "succeeded");
    const unknown = "AAAAAAAAAAAAAAAAAAAAAA";
    await (await fetch(new URL(`/v1/jobs/${unknown}`, running.server.url))).text();
    await jobLines(running, 1);
    const lines = await linesUntilNow(running, 0);
    const created = lines.find((line) => line.route === "POST /v1/jobs");
    assert.equal(created?.jobId, id);
    assert.equal(created.status, 202);
    const polls = lines.filter((line) => line.route === "GET /v1/jobs/{id}");
    assert.ok(polls.some((line) => line.jobId === id && line.status === 200));
    const missing = polls.find((line) => line.status === 404);
    assert.ok(missing !== undefined);
    assert.equal(missing.jobId, undefined);
    assert.equal(missing.code, "job-not-found");
    const [finished, ...more] = lines.filter((line) => line.event === "job");
    assert.equal(more.length, 0);
    assert.equal(finished?.level, "info");
    assert.equal(finished.jobId, id);
    assert.equal(finished.state, "succeeded");
    assert.equal(finished.outcome, "ok");
    assert.equal(typeof finished.ms, "number");
    const text = running.stderr;
    assert.ok(!text.includes(unknown), "an id that names no job stays off the log");
    assert.ok(!text.includes(String(invoice().report.title)), "nothing of the request");
  } finally {
    await running.server.close();
  }
});

test("a job past its time limit is logged with the step that ran out of time", async () => {
  // time for the steps before the print, also on a busy machine: the time runs out in the print
  const running = await started({
    PAGESTONE_LOG_FORMAT: "json",
    PAGESTONE_JOBS_TIMEOUT_MS: "2000",
  });
  try {
    const held = holdPrints(running.engine);
    const { id } = (await (await create(running)).json()) as Status;
    await held.printing();
    // the print never ends: the job fails once its 2 s are up
    const status = await until(running, id, "failed");
    assert.deepEqual([status.problem?.code, status.problem?.step], ["job-timeout", "print"]);
    // the hint names the job's own limit, not the one of a synchronous render
    assert.match(status.problem?.hint ?? "", /jobs\.timeoutMs/);
    assert.doesNotMatch(status.problem?.hint ?? "", /limits\.jobTimeoutMs|as a job/);
    const [job] = await jobLines(running, 1);
    assert.deepEqual([job?.code, job?.step, job?.path], ["job-timeout", "print", undefined]);
  } finally {
    await running.server.close();
  }
});

test("a failed job is logged at the level of its problem, a cancelled one at info", async () => {
  const running = await started({ PAGESTONE_LOG_FORMAT: "json" });
  try {
    running.engine.print = () => Promise.reject(new PdfEngineError("print-crash", "Crashed."));
    const failed = (await (await create(running)).json()) as Status;
    await until(running, failed.id, "failed");
    const held = holdPrints(running.engine);
    const cancelled = (await (await create(running)).json()) as Status;
    await held.printing();
    await fetch(new URL(`/v1/jobs/${cancelled.id}`, running.server.url), { method: "DELETE" });
    await until(running, cancelled.id, "cancelled");
    const jobs = await jobLines(running, 2);
    assert.deepEqual(
      jobs.map(({ jobId, level, state, outcome, code }) => [jobId, level, state, outcome, code]),
      [
        [failed.id, "error", "failed", "error", "print-crash"],
        [cancelled.id, "info", "cancelled", "ok", undefined],
      ],
    );
  } finally {
    await running.server.close();
  }
});
