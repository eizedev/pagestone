// A job's record changes in one step in the store (#349): a change never brings back a job that
// was removed meanwhile, and two changes never undo each other.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { settingsWith } from "../../src/engine/index.ts";
import { Jobs } from "../../src/server/jobs/jobs.ts";
import { FolderStore, type JobStore, type JobWebhook } from "../../src/server/jobs/store.ts";
import { waitFor } from "../wait.ts";
import { invoice, rendererOf } from "./helpers.ts";

const webhook = (attempts: number): JobWebhook => ({
  url: "https://hooks.example.com/",
  endpointId: "ep_x",
  state: "pending",
  attempts,
});

/** A store that answers each call a moment later, as a remote one would (#54). */
function remote(store: FolderStore): JobStore {
  const later = <T>(value: () => Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      setTimeout(() => {
        value().then(resolve, reject);
      }, 5);
    });
  return {
    put: (record) => later(() => store.put(record)),
    get: (id) => later(() => store.get(id)),
    update: (id, change) => later(() => store.update(id, change)),
    all: () => later(() => store.all()),
    putRequest: (id, sent) => later(() => store.putRequest(id, sent)),
    takeRequest: (id) => later(() => store.takeRequest(id)),
    putResult: (id, pdf) => later(() => store.putResult(id, pdf)),
    result: (id) => later(() => store.result(id)),
    remove: (id) => later(() => store.remove(id)),
    close: () => later(() => store.close()),
  };
}

test("a webhook's record never brings back a job removed meanwhile", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-jobs-test-"));
  const folder = await FolderStore.open(dir);
  const store = remote(folder);
  const settings = settingsWith();
  const jobs = new Jobs({ store, settings: settings.jobs, renderer: rendererOf(settings) });
  try {
    const sent = {
      request: invoice(),
      contents: new Map<string, Uint8Array>(),
      settings: settingsWith(),
    };
    const { id } = await jobs.create("alice", sent);
    await waitFor(
      "the job succeeded",
      async () => (await jobs.get("alice", id)).state === "succeeded",
    );
    // the removal and the webhook's record run at the same time
    await Promise.all([jobs.cancel("alice", id), jobs.recordWebhook(id, webhook(1))]);
    assert.equal(await folder.get(id), undefined);
  } finally {
    await jobs.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
