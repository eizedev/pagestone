// The contract of the answers of a busy server: a job past a limit, a job that runs, and a render
// the wait list has no room for are answered as the OpenAPI document says (contract.test.ts has
// the rest).
import { test } from "node:test";
import { conformsTo, type Document } from "./contract-helpers.ts";
import { invoice, postJson, started, type Started } from "./helpers.ts";
import { holdPrints } from "./jobs-helpers.ts";

/** Checks `response` against the document `running` serves. */
async function conforms(running: Started, method: string, path: string, response: Response) {
  const answer = await fetch(new URL("/v1/openapi.json", running.server.url));
  await conformsTo((await answer.json()) as Document, method, path, response);
}

test("answers a job past a limit and a job that runs as the OpenAPI document says", async () => {
  const busy = await started({ PAGESTONE_JOBS_MAX_PER_OWNER: "1" });
  // a print that waits until the stop cancels its job
  busy.engine.print = (_html, job) =>
    new Promise((_resolve, reject) => {
      job?.signal?.addEventListener("abort", () => {
        reject(job.signal?.reason as Error);
      });
    });
  try {
    const created = await postJson(busy.server, "/v1/jobs", invoice());
    const result = new URL(`${created.headers.get("location") ?? ""}/result`, busy.server.url);
    await conforms(busy, "get", "/v1/jobs/{id}/result", await fetch(result));
    await conforms(busy, "post", "/v1/jobs", await postJson(busy.server, "/v1/jobs", invoice()));
  } finally {
    await busy.server.close();
  }
});

test("answers a render the wait list has no room for as the OpenAPI document says", async () => {
  const busy = await started({ PAGESTONE_LIMITS_CONCURRENCY_WAIT_LIST: "0" });
  const held = holdPrints(busy.engine);
  try {
    const first = postJson(busy.server, "/v1/render", invoice());
    await held.printing();
    await conforms(
      busy,
      "post",
      "/v1/render",
      await postJson(busy.server, "/v1/render", invoice()),
    );
    held.finish();
    await conforms(busy, "post", "/v1/render", await first);
  } finally {
    await busy.server.close();
  }
});
