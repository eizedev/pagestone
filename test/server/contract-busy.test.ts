// The contract of the answers of a busy server: a job past a limit, a job that runs, and a render
// or a check the wait list has no room for are answered as the OpenAPI document says, with
// Retry-After (contract.test.ts has the rest). A render's 429 points to /v1/jobs (#313).
import assert from "node:assert/strict";
import { test } from "node:test";
import { conformsTo, type Document } from "./contract-helpers.ts";
import { invoice, postJson, started, TYPICAL_RENDER_MS, type Started } from "./helpers.ts";
import { holdPrints } from "./jobs-helpers.ts";

/** The hint of the problem `response` answers with. */
const hintOf = async (response: Response) =>
  ((await response.clone().json()) as { hint?: string }).hint;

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

test("answers a render and a check the wait list has no room for as the OpenAPI document says", async () => {
  const busy = await started({ PAGESTONE_LIMITS_CONCURRENCY_WAIT_LIST: "0" });
  const held = holdPrints(busy.engine);
  try {
    const first = postJson(busy.server, "/v1/render", invoice());
    await held.printing();
    const render = await postJson(busy.server, "/v1/render", invoice());
    assert.match((await hintOf(render)) ?? "", /^Send the request to \/v1\/jobs:/);
    await conforms(busy, "post", "/v1/render", render);
    // a job renders, so a check is not pointed to one
    const check = await postJson(busy.server, "/v1/validate", invoice());
    assert.equal(check.status, 429);
    assert.equal(await hintOf(check), undefined);
    await conforms(busy, "post", "/v1/validate", check);
    held.finish();
    await conforms(busy, "post", "/v1/render", await first);
  } finally {
    await busy.server.close();
  }
});

test("answers a render that could not finish in time with the way to a job, as the document says", async () => {
  // one render runs, so the next would wait a mean render and render one more: past the limit
  const limit = String(TYPICAL_RENDER_MS + TYPICAL_RENDER_MS / 2);
  const busy = await started({ PAGESTONE_LIMITS_JOB_TIMEOUT_MS: limit });
  const held = holdPrints(busy.engine);
  try {
    const first = postJson(busy.server, "/v1/render", invoice());
    await held.printing();
    const render = await postJson(busy.server, "/v1/render", invoice());
    assert.equal(render.status, 429);
    assert.match((await hintOf(render)) ?? "", /^Send the request to \/v1\/jobs:/);
    await conforms(busy, "post", "/v1/render", render);
    held.finish();
    await first;
  } finally {
    await busy.server.close();
  }
});

test("every 429 of the OpenAPI document declares Retry-After in whole seconds", async () => {
  const running = await started();
  try {
    const answer = await fetch(new URL("/v1/openapi.json", running.server.url));
    const { paths } = (await answer.json()) as Document;
    const busy = Object.entries(paths).flatMap(([path, operations]) =>
      Object.entries(operations).flatMap(([method, { responses }]) =>
        responses["429"] === undefined ? [] : [[`${method} ${path}`, responses["429"]] as const],
      ),
    );
    assert.ok(busy.length >= 4, "render, validate, jobs and the MCP endpoint");
    for (const [where, documented] of busy) {
      const header = (
        documented as { headers?: Record<string, { required?: boolean; schema?: object }> }
      ).headers?.["Retry-After"];
      assert.deepEqual(header?.schema, { type: "integer", minimum: 1 }, where);
      assert.equal(header.required, true, where);
    }
  } finally {
    await running.server.close();
  }
});
