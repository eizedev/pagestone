// The requests of waiting jobs (#315): kept as files in the jobs' folder, not in memory, read back
// whole when the job renders, and removed once it starts or ends.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { settingsWith } from "../../src/engine/index.ts";
import { Jobs } from "../../src/server/jobs/jobs.ts";
import { FolderStore } from "../../src/server/jobs/store.ts";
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
