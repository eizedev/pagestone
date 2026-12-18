// How many renders fit in the container: read from its cgroup, at least one, no more than its
// CPUs, and the setting wins. The renders' times: the mean of the last ones, the estimate of a
// wait, and Retry-After.
import assert from "node:assert/strict";
import { availableParallelism } from "node:os";
import { suite, test } from "node:test";
import { JobTimeoutError, settingsWith } from "../../src/engine/index.ts";
import { slotLimitsOf } from "../../src/server/capacity.ts";
import { renderNow } from "../../src/server/render.ts";
import { RenderTimes, retryAfter } from "../../src/server/render-times.ts";
import { invoice, rendererOf, TYPICAL_RENDER_MS } from "./helpers.ts";
import { holdPrints } from "./jobs-helpers.ts";

const MIB = 1024 * 1024;
const DEFAULTS = settingsWith().concurrency;

/** A cgroup with the files given, by their paths under /sys/fs/cgroup. */
const cgroup = (files: Record<string, string>) => (path: string) =>
  Promise.resolve(files[path.replace("/sys/fs/cgroup/", "")]);

/** The slots of a server without the setting, in a container with the cgroup files given. */
async function slotsIn(files: Record<string, string>) {
  const { limits, source } = await slotLimitsOf(DEFAULTS, cgroup(files));
  return { slots: limits.count, source };
}

/** The slots in a container with `mib` of memory and `cpus` CPUs, in cgroup v2's words. */
const fits = async (mib: number, cpus = 8) =>
  (await slotsIn({ "memory.max": String(mib * MIB), "cpu.max": `${String(cpus * 1e5)} 100000` }))
    .slots;

suite("the slots", () => {
  test("are as many as fit in the memory after the server's own 300 MiB, at 450 MiB each", async () => {
    const most = Math.min(8, availableParallelism());
    assert.equal(await fits(1024), 1);
    assert.equal(await fits(2048), Math.min(3, most));
    assert.equal(await fits(300 + 4 * 450), Math.min(4, most));
    assert.equal(await fits(300 + 4 * 450 - 1), Math.min(3, most));
    // a container too small for one still gets one: it renders, or fails as it would anyway
    assert.equal(await fits(512), 1);
  });

  test("are no more than the CPUs, a part of a CPU rounded up", async () => {
    assert.equal(await fits(8192, 1), 1);
    const half = { "memory.max": String(8192 * MIB), "cpu.max": "150000 100000" };
    assert.equal((await slotsIn(half)).slots, Math.min(2, availableParallelism()));
  });

  test("are one without a memory limit: cgroup v2's max, v1's huge number, or none", async () => {
    const one = { slots: 1, source: "default" };
    assert.deepEqual(await slotsIn({ "memory.max": "max", "cpu.max": "max 100000" }), one);
    const v1 = (limit: string) => ({ "memory/memory.limit_in_bytes": limit });
    assert.deepEqual(await slotsIn(v1("9223372036854771712")), one);
    assert.deepEqual(await slotsIn({}), one);
    assert.deepEqual(await slotsIn(v1(String(1024 * MIB))), { slots: 1, source: "container" });
  });

  test("are what the setting says, whatever the container holds", async () => {
    const set = settingsWith({ "limits.concurrency.slots": 5, "limits.concurrency.waitList": 9 });
    const two = cgroup({ "memory.max": String(2048 * MIB) });
    assert.deepEqual(await slotLimitsOf(set.concurrency, two), {
      limits: { count: 5, waitList: 9, waitPerCaller: 2 },
      source: "setting",
    });
  });
});

suite("the renders' times", () => {
  test("are the mean of the last ones, a typical render before there are any", () => {
    const times = new RenderTimes();
    assert.ok(times.mean > 0);
    times.record(1000);
    times.record(3000);
    assert.equal(times.mean, 2000);
    for (let i = 0; i < 30; i += 1) times.record(500);
    assert.equal(times.mean, 500, "only the last renders count");
  });

  test("count a render that hit the time limit, which held its slot that long", async () => {
    const renderer = rendererOf(settingsWith());
    holdPrints(renderer.engine);
    const sent = { request: invoice(), contents: new Map<string, Uint8Array>() };
    await assert.rejects(renderNow(sent, renderer, 200), JobTimeoutError);
    // the render counts as at least a mean one, the typical render of a server that finished none
    assert.equal(renderer.times.mean, TYPICAL_RENDER_MS);
    renderer.times.record(100);
    await assert.rejects(renderNow(sent, renderer, 2500), JobTimeoutError);
    // the one that ran 2.5 s counts as long as it ran: (1500 + 100 + about 2500) / 3
    assert.ok(renderer.times.mean > 1300, String(renderer.times.mean));
  });

  test("count a timeout as at least a mean render: one that waited had less than the limit", () => {
    const times = new RenderTimes();
    times.record(1000);
    times.recordTimedOut(200);
    assert.equal(times.mean, 1000);
  });

  test("estimate a wait by the rounds of renders ahead, and none with a slot free", () => {
    const times = new RenderTimes();
    times.record(1000);
    assert.equal(times.waitMs(5, 2, false), 0);
    assert.equal(times.waitMs(0, 2, true), 1000);
    assert.equal(times.waitMs(1, 2, true), 1000);
    assert.equal(times.waitMs(2, 2, true), 2000);
    assert.equal(times.waitMs(4, 1, true), 5000);
  });

  test("give Retry-After in whole seconds, rounded up, at least 1", () => {
    const seconds = [0, 1, 1000, 1001].map((ms) => retryAfter(ms));
    assert.deepEqual(seconds, ["1", "1", "1", "2"]);
  });
});
