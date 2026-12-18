// The requests of waiting jobs (#315): kept as files in the jobs' folder, not in memory, read back
// whole when the job renders, and removed once it starts or ends.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { settingsWith } from "../../src/engine/index.ts";
import { Jobs } from "../../src/server/jobs/jobs.ts";
import { FolderStore, type JobStore } from "../../src/server/jobs/store.ts";
import type { HttpProblem } from "../../src/server/problem.ts";
import { invoice, rendererOf } from "./helpers.ts";
import { holdPrints } from "./jobs-helpers.ts";

/** Waits until `jobs` shows the job `id` of alice in `state`. */
async function until(jobs: Jobs, id: string, state: string): Promise<void> {
  for (let tries = 0; tries < 200; tries += 1) {
    if ((await jobs.get("alice", id)).state === state) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`job ${id} never became ${state}`);
}

/** A store in a new folder, and what removes the folder. */
async function store() {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-jobs-test-"));
  return {
    store: await FolderStore.open(dir),
    dir,
    done: () => {
      rmSync(dir, { recursive: true });
    },
  };
}

test("a request comes back whole, its parts byte for byte, and only once", async () => {
  const { store: jobs, dir, done } = await store();
  try {
    const request = { ...invoice(), title: "Zeile\nzwei, ä and \u{1F4C4}" };
    const contents = new Map([
      ["sales.csv", new TextEncoder().encode("region,total\nnorth,1\n")],
      ["empty.csv", new Uint8Array()],
      ["raw.bin", Uint8Array.from([0, 10, 13, 255, 10])],
    ]);
    await jobs.putRequest("G7nqkK2v1wq0b8Qy4m3ZrA", { request, contents });
    const file = join(dir, "G7nqkK2v1wq0b8Qy4m3ZrA.request");
    if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
    const taken = await jobs.takeRequest("G7nqkK2v1wq0b8Qy4m3ZrA");
    assert.ok(taken !== undefined);
    assert.deepEqual(taken.request, request);
    assert.deepEqual(
      [...taken.contents].map(([name, bytes]) => [name, [...bytes]]),
      [...contents].map(([name, bytes]) => [name, [...bytes]]),
    );
    assert.equal(existsSync(file), false);
    assert.equal(await jobs.takeRequest("G7nqkK2v1wq0b8Qy4m3ZrA"), undefined);
  } finally {
    done();
  }
});

test("a waiting job keeps its request in the folder until it renders; a cancelled one none", async () => {
  const { store: kept, dir, done } = await store();
  const settings = settingsWith();
  const renderer = rendererOf(settings);
  const held = holdPrints(renderer.engine);
  const jobs = new Jobs({ store: kept, settings: settings.jobs, renderer });
  const sent = () => ({ request: invoice(), contents: new Map<string, Uint8Array>() });
  const fileOf = (id: string) => join(dir, `${id}.request`);
  try {
    // the renderer has one slot: the first job renders, the next two wait
    const first = await jobs.create("alice", sent());
    await held.printing();
    const waiting = await jobs.create("alice", sent());
    const cancelled = await jobs.create("alice", sent());
    assert.equal(existsSync(fileOf(first.id)), false, "a rendering job's request is taken");
    assert.ok(existsSync(fileOf(waiting.id)));
    await jobs.cancel("alice", cancelled.id);
    await until(jobs, cancelled.id, "cancelled");
    assert.equal(existsSync(fileOf(cancelled.id)), false);
    held.finish();
    await until(jobs, waiting.id, "running");
    assert.equal(existsSync(fileOf(waiting.id)), false);
    await held.printing();
    held.finish();
    await until(jobs, waiting.id, "succeeded");
  } finally {
    await jobs.close();
    done();
  }
});

/** Jobs on `kept` with a renderer of one slot whose prints wait until a test finishes them. */
function heldJobs(kept: JobStore) {
  const settings = settingsWith();
  const renderer = rendererOf(settings);
  const held = holdPrints(renderer.engine);
  return { jobs: new Jobs({ store: kept, settings: settings.jobs, renderer }), held };
}

const request = () => ({ request: invoice(), contents: new Map<string, Uint8Array>() });

test("a request the folder cannot take creates no job and answers 503", async () => {
  const { store: kept, done } = await store();
  // a store whose disk is full for requests
  const full: JobStore = {
    put: (record) => kept.put(record),
    get: (id) => kept.get(id),
    update: (id, change) => kept.update(id, change),
    all: () => kept.all(),
    putRequest: () => Promise.reject(new Error("ENOSPC")),
    takeRequest: (id) => kept.takeRequest(id),
    putResult: (id, pdf) => kept.putResult(id, pdf),
    result: (id) => kept.result(id),
    remove: (id) => kept.remove(id),
    close: () => kept.close(),
  };
  const { jobs } = heldJobs(full);
  try {
    await assert.rejects(jobs.create("alice", request()), (error: HttpProblem) => {
      assert.deepEqual([error.problem.status, error.problem.code], [503, "jobs-store-full"]);
      return true;
    });
    assert.deepEqual(await kept.all(), []);
  } finally {
    await jobs.close();
    done();
  }
});

test("a job whose request is gone fails; a stop leaves no request behind", async () => {
  const { store: kept, dir, done } = await store();
  await kept.claim();
  const { jobs, held } = heldJobs(kept);
  try {
    const first = await jobs.create("alice", request());
    await held.printing();
    const lost = await jobs.create("alice", request());
    const waiting = await jobs.create("alice", request());
    rmSync(join(dir, `${lost.id}.request`));
    held.finish();
    await until(jobs, first.id, "succeeded");
    await until(jobs, lost.id, "failed");
    assert.equal((await jobs.get("alice", lost.id)).problem?.status, 500);
    await held.printing();
    assert.equal(existsSync(join(dir, `${waiting.id}.request`)), false);
    const last = await jobs.create("alice", request());
    assert.ok(existsSync(join(dir, `${last.id}.request`)));
    await jobs.close();
    assert.deepEqual(readdirSync(dir), []);
  } finally {
    await jobs.close();
    done();
  }
});
