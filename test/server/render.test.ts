// The server's one render: renders wait for a place in the order they came, the wait counts
// against the time limit, and the server prints with Chromium as the command line does.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  JobTimeoutError,
  settingsWith,
  DEFAULT_BRANDING,
  type PdfJob,
} from "../../src/engine/index.ts";
import { render } from "../../src/server/render.ts";
import { Slots } from "../../src/server/slots.ts";
import { objectNamesRequest } from "../engine/charts/fixtures.ts";
import { fakeEngine, invoice, postJson, started } from "./helpers.ts";

/** A renderer with one place, a fake engine and the time limit `limit`. */
function renderer(limit: number) {
  return {
    engine: fakeEngine(),
    settings: settingsWith({ "limits.jobTimeoutMs": limit }),
    branding: DEFAULT_BRANDING,
    slots: new Slots(1),
  };
}

const sent = () => ({ request: invoice(), contents: new Map<string, Uint8Array>() });
const never = new AbortController().signal;

suite("the places to render in", () => {
  test("give a place in the order the renders asked, once the one before gives it back", async () => {
    const slots = new Slots(1);
    const order: string[] = [];
    const first = await slots.take(never);
    const second = slots.take(never).then((release) => (order.push("second"), release));
    const third = slots.take(never).then((release) => (order.push("third"), release));
    first();
    first(); // giving it back twice frees no second place
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(order, ["second"]);
    (await second)();
    (await third)();
    assert.deepEqual(order, ["second", "third"]);
  });

  test("let a render that gives up leave the list", async () => {
    const slots = new Slots(1);
    const held = await slots.take(never);
    const controller = new AbortController();
    const waiting = slots.take(controller.signal);
    controller.abort(new Error("gone"));
    await assert.rejects(waiting, /gone/);
    held();
    // the place is free: the next render takes it at once
    (await slots.take(never))();
  });
});

suite("a render", () => {
  test("that waits past its time limit fails with job-timeout, while waiting for its turn", async () => {
    const shared = renderer(50);
    const held = await shared.slots.take(never);
    await assert.rejects(render(sent(), shared, never), (error: unknown) => {
      assert.ok(error instanceof JobTimeoutError);
      assert.equal(error.step, "queue");
      assert.equal(error.limit, 50);
      return true;
    });
    held();
  });

  test("has only the time the wait left, and names the limit the operator set", async () => {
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
    const held = await shared.slots.take(never);
    setTimeout(held, 1000);
    const begun = performance.now();
    await assert.rejects(render(sent(), shared, never), (error: unknown) => {
      assert.ok(error instanceof JobTimeoutError);
      assert.deepEqual([error.step, error.limit], ["print", 2000]);
      return true;
    });
    // 2 s in all: the print had the 1 s the wait left, not 2 s more
    const ended = performance.now();
    assert.ok(printed - begun >= 990, "the render waited for its place");
    assert.ok(ended - begun < 2600, `ended after ${String(ended - begun)} ms`);
  });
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
