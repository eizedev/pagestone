// The clean-up of the uploaded reports: the end of the trash, and what a server left that stopped at
// each step of a change. Files are made old by their time, as a day would.
import assert from "node:assert/strict";
import { existsSync, readdirSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { shown, trashed, untrashed } from "../../../../src/engine/reports/uploads/changes.ts";
import { ReportConflict, type UploadStore } from "../../../../src/engine/reports/uploads/store.ts";
import { sweep } from "../../../../src/engine/reports/uploads/sweep.ts";
import { change, filesOf, NAME, textOf, upload, withStore } from "./own.ts";

const DAY = 24 * 60 * 60 * 1000;
const TRASH = 30 * DAY;
const later = (days: number) => new Date(Date.now() + days * DAY);

/** Makes every file in `folder` two days old. */
function age(folder: string): void {
  const then = new Date(Date.now() - 2 * DAY);
  for (const name of readdirSync(folder)) utimesSync(join(folder, name), then, then);
}

const run = (store: UploadStore, now = new Date()) => sweep(store, TRASH, now);

test("the trash keeps a report for its days, then it is gone and its name free", async () => {
  await withStore(async (store) => {
    await upload(store, "stays", "one");
    const found = await upload(store, NAME, "one");
    const inTrash = await store.commit(found, trashed(found, new Date()));
    assert.deepEqual((await run(store, later(29))).removed, []);
    assert.deepEqual(await store.find(NAME), inTrash);
    assert.deepEqual((await run(store, later(31))).removed, [NAME]);
    assert.equal((await store.find(NAME)).report, undefined);
    await upload(store, NAME, "again");
  });
});

test("removes what a stopped server left once it is a day old, and nothing that counts", async () => {
  await withStore(async (store) => {
    let found = await change(store, await upload(store, NAME, "one"), "two");
    found = await store.commit(found, shown(found, true));
    const folder = store.folder(NAME);
    const before = filesOf(store);
    writeFileSync(join(folder, "c-left.json"), "written, but no state names it");
    writeFileSync(join(store.passage, "left.part"), "a state on its way");
    writeFileSync(join(folder, "notes.txt"), "not the store's");
    await run(store);
    assert.ok(existsSync(join(folder, "c-left.json")), "a change may still be on its way");
    age(folder);
    age(store.passage);
    await run(store);
    assert.deepEqual(filesOf(store), [...before, "notes.txt"].sort());
    assert.deepEqual(readdirSync(store.passage), []);
    assert.deepEqual(await store.find(NAME), found);
    assert.equal(await textOf(store, found, 1), "one");
  });
});

test("a report removed for good never comes back, also when its old states were left", async () => {
  await withStore(async (store) => {
    const found = await upload(store, NAME, "one");
    await store.commit(found, undefined);
    // as a server leaves it that stopped right after it wrote that the report is gone
    writeFileSync(join(store.folder(NAME), "000001.json"), "an older state");
    age(store.folder(NAME));
    await run(store);
    assert.deepEqual(filesOf(store), ["000002.json"]);
    assert.equal((await store.find(NAME)).report, undefined);
  });
});

test("leaves a damaged report as it is", async () => {
  await withStore(async (store) => {
    await change(store, await upload(store, NAME, "one"), "two");
    truncateSync(join(store.folder(NAME), "000002.json"));
    age(store.folder(NAME));
    const before = filesOf(store);
    await run(store, later(100));
    assert.deepEqual(filesOf(store), before);
  });
});

test("a report brought back while the trash is emptied stays", async () => {
  await withStore(async (store) => {
    const found = await upload(store, NAME, "one");
    const inTrash = await store.commit(found, trashed(found, new Date()));
    // the sweep finds it in the trash, then its owner is faster
    const back = await store.commit(inTrash, untrashed(inTrash));
    store.find = () => Promise.resolve(inTrash);
    assert.deepEqual(await run(store, later(31)), { removed: [], failed: [] });
    Reflect.deleteProperty(store, "find");
    assert.deepEqual(await store.find(NAME), back);
  });
});

test("who knew a report or a free name before a sweep does not win over who came after", async () => {
  await withStore(async (store) => {
    const old = await upload(store, NAME, "one");
    const free = await store.commit(old, undefined);
    age(store.folder(NAME));
    await run(store);
    const anew = await upload(store, NAME, "anew");
    // so that no late state is ever the newest, also when its server stops before it takes it back
    assert.ok(anew.number > free.number);
    for (const late of [old, free]) {
      await assert.rejects(store.commit(late, shown(old, true)), ReportConflict);
      assert.deepEqual(await store.find(NAME), anew);
    }
    assert.equal(await textOf(store, anew), "anew");
  });
});

test("one report it cannot tidy up keeps it from no other", async () => {
  await withStore(async (store) => {
    for (const name of ["a", "b"]) {
      const found = await upload(store, name, "one");
      await store.commit(found, trashed(found, new Date()));
    }
    const commit = store.commit.bind(store);
    const error = new Error("EACCES");
    store.commit = (found, ...rest) =>
      found.name === "a" ? Promise.reject(error) : commit(found, ...rest);
    assert.deepEqual(await run(store, later(31)), {
      removed: ["b"],
      failed: [{ name: "a", error }],
    });
  });
});
