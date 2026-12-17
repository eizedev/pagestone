// What the tests of the render's time limit expect of a job that ran past it (job.ts).
import assert from "node:assert/strict";
import { JobTimeoutError, type JobStep } from "../../src/engine/index.ts";

/** Expects a JobTimeoutError for `step`, and that the job ended within `limit` and a margin. */
export async function timesOut(job: Promise<unknown>, step: JobStep, limit: number): Promise<void> {
  const started = performance.now();
  await assert.rejects(job, (error: unknown) => {
    assert.ok(error instanceof JobTimeoutError, String(error));
    assert.deepEqual([error.code, error.step, error.limit], ["job-timeout", step, limit]);
    return true;
  });
  // the margin covers ending the worker or closing the context, on a slow machine
  assert.ok(performance.now() - started < limit + 2_000, "the job ended late");
}
