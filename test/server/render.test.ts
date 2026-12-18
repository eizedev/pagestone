// The server's one render: the wait counts against the time limit, a request that could not
// finish in time is refused at once, and the server prints with Chromium as the command line does.
// The wait list itself: slots.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { JobTimeoutError, settingsWith, type PdfJob } from "../../src/engine/index.ts";
import { HttpProblem } from "../../src/server/problem.ts";
import { render } from "../../src/server/render.ts";
import { objectNamesRequest } from "../engine/charts/fixtures.ts";
import { invoice, postJson, rendererOf, started } from "./helpers.ts";

/** A renderer with one slot, a fake engine, the time limit `limit`, and renders of `mean` ms. */
function renderer(limit: number, mean = 10) {
  const shared = rendererOf(settingsWith({ "limits.jobTimeoutMs": limit }));
  shared.times.record(mean);
  return shared;
}

const sent = () => ({ request: invoice(), contents: new Map<string, Uint8Array>() });
const never = new AbortController().signal;
const ask = { caller: "someone", bounded: false };

test("a render that waits past its time limit fails with job-timeout, while waiting for its turn", async () => {
  const shared = renderer(50);
  const held = await shared.slots.take(never, ask);
  await assert.rejects(render(sent(), shared, never, "caller"), (error: unknown) => {
    assert.ok(error instanceof JobTimeoutError);
    assert.equal(error.step, "queue");
    assert.equal(error.limit, 50);
    return true;
  });
  held();
});

test("a render that could not finish in time is refused at once, with when to come back", async () => {
  // renders take 3 s; one runs, so the next would wait 3 s and render 3 s more: past 5 s
  const shared = renderer(5000, 3000);
  const held = await shared.slots.take(never, ask);
  const begun = performance.now();
  await assert.rejects(render(sent(), shared, never, "caller"), (error: unknown) => {
    assert.ok(error instanceof HttpProblem);
    assert.deepEqual([error.problem.status, error.problem.code], [429, "server-busy"]);
    assert.equal(error.headers["retry-after"], "3");
    return true;
  });
  assert.ok(performance.now() - begun < 500, "refused without waiting");
  held();
  // with the slot free it renders, though a mean render would not fit
  const { pdf } = await render(sent(), renderer(1000, 3000), never, "caller");
  assert.ok(pdf.byteLength > 0);
});

test("a render is not refused for the jobs of another caller, which take turns with it", async () => {
  // renders take 3 s and twenty jobs of one owner wait: in a line of arrival that is 63 s, but a
  // new caller's turn comes after one of them
  const shared = renderer(20_000, 3000);
  const controller = new AbortController();
  const held = await shared.slots.take(never, ask);
  const jobs = Array.from({ length: 20 }, () => shared.slots.take(controller.signal, ask));
  const rendered = render(sent(), shared, never, "caller");
  controller.abort(new Error("gone"));
  await Promise.allSettled(jobs);
  held();
  assert.ok((await rendered).pdf.byteLength > 0);
});

test("a render past the wait list's room is refused at once", async () => {
  const shared = renderer(60_000);
  const held = await shared.slots.take(never, ask);
  const controller = new AbortController();
  // the default wait list holds two of one caller
  const waiting = [1, 2].map(() => render(sent(), shared, controller.signal, "caller"));
  await assert.rejects(render(sent(), shared, never, "caller"), (error: unknown) => {
    assert.ok(error instanceof HttpProblem);
    assert.equal(error.problem.status, 429);
    assert.match(error.problem.detail, /waitPerCaller/);
    return true;
  });
  controller.abort(new Error("gone"));
  await Promise.allSettled(waiting);
  held();
});

test("a render has only the time the wait left, and names the limit the operator set", async () => {
  const shared = renderer(2000);
  // a print that runs until its job's time is up, and says when it started
  let printed = 0;
  shared.engine.print = (_html: string, job?: PdfJob) =>
    new Promise((_resolve, reject) => {
      printed = performance.now();
      job?.signal?.addEventListener("abort", () => {
        reject(job.signal?.reason as Error);
      });
    });
  const held = await shared.slots.take(never, ask);
  setTimeout(held, 1000);
  const begun = performance.now();
  await assert.rejects(render(sent(), shared, never, "caller"), (error: unknown) => {
    assert.ok(error instanceof JobTimeoutError);
    assert.deepEqual([error.step, error.limit], ["print", 2000]);
    return true;
  });
  // 2 s in all: the print had the 1 s the wait left, not 2 s more
  const ended = performance.now();
  assert.ok(printed - begun >= 990, "the render waited for its place");
  assert.ok(ended - begun < 2600, `ended after ${String(ended - begun)} ms`);
});

test("the server prints a request with Chromium", { timeout: 120_000 }, async () => {
  const { createChromiumEngine } = await import("../../src/engine/index.ts");
  const running = await started({}, Object.assign(createChromiumEngine(), { closed: false }));
  try {
    const response = await postJson(running.server, "/v1/render", invoice());
    assert.equal(response.status, 200);
    const pdf = Buffer.from(await response.arrayBuffer());
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  } finally {
    await running.server.close();
  }
});

test(
  "names Object.prototype has print in charts, and the server prints on",
  { timeout: 120_000 },
  async () => {
    const { createChromiumEngine } = await import("../../src/engine/index.ts");
    const running = await started({}, Object.assign(createChromiumEngine(), { closed: false }));
    try {
      for (const body of [objectNamesRequest(), invoice()]) {
        const response = await postJson(running.server, "/v1/render", body);
        assert.equal(response.status, 200, await response.clone().text());
        const pdf = Buffer.from(await response.arrayBuffer());
        assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
      }
    } finally {
      await running.server.close();
    }
  },
);
