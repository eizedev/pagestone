// A caller's signal stops a job as its deadline does (job.ts): the step that runs gets the abort,
// and the job rejects with the signal's reason. A REST job its caller cancels relies on it (#32).
import assert from "node:assert/strict";
import { test } from "node:test";
import { runJob } from "../../src/engine/index.ts";

test("a caller's signal stops the step that runs with the signal's reason", async () => {
  const caller = new AbortController();
  const cancelled = new Error("cancelled");
  let stopped = false;
  const job = runJob(
    (job) =>
      job.step("print", (signal) => {
        caller.abort(cancelled);
        return new Promise((_, reject) => {
          const stop = () => {
            stopped = true;
            reject(signal.reason as Error);
          };
          if (signal.aborted) stop();
          else signal.addEventListener("abort", stop);
        });
      }),
    { timeoutMs: 1_000, signal: caller.signal },
  );
  await assert.rejects(job, (error) => error === cancelled);
  assert.ok(stopped);
});

test("a caller's signal that aborted already starts nothing", async () => {
  let ran = false;
  const signal = AbortSignal.abort(new Error("cancelled"));
  await assert.rejects(
    runJob(() => Promise.resolve((ran = true)), { signal }),
    /cancelled/,
  );
  assert.equal(ran, false);
});
