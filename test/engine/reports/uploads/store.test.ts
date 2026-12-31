// The store of uploaded reports: what each change keeps, that no change is lost when two come at
// once or one comes late, and what a full store or a missing volume does.
import assert from "node:assert/strict";
import { existsSync, readFileSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  changed,
  created,
  restored,
  shown,
  trashed,
  untrashed,
} from "../../../../src/engine/reports/uploads/changes.ts";
import { newContent } from "../../../../src/engine/reports/uploads/state.ts";
import { ReportConflict, UploadStore } from "../../../../src/engine/reports/uploads/store.ts";
import { StoreFull } from "../../../../src/engine/reports/uploads/usage.ts";
import { ANNA, bytes, change, filesOf, LIMITS, NAME, textOf, upload, withStore } from "./own.ts";

const now = new Date("2027-01-15T10:00:00Z");

test("keeps what was uploaded byte for byte, for the next server too", async () => {
  await withStore(async (store, dir) => {
    const text = '{ "a":  1 }\r\n\u00e4';
    await upload(store, NAME, text);
    const again = await UploadStore.open(dir, LIMITS);
    const found = await again.find(NAME);
    assert.equal(await textOf(again, found), text);
    assert.deepEqual(found.report?.owner, ANNA);
    assert.equal(found.report.shared, false);
    assert.deepEqual(await again.names(), [NAME]);
    if (process.platform !== "win32") {
      assert.equal(statSync(store.folder(NAME)).mode & 0o777, 0o700);
      for (const file of filesOf(store)) {
        assert.equal(statSync(join(store.folder(NAME), file)).mode & 0o777, 0o600, file);
      }
    }
  });
});

test("a change adds a version, an old one comes back under a new number, the oldest go", async () => {
  await withStore(async (store) => {
    let found = await upload(store, NAME, "one");
    found = await change(store, found, "two", 3);
    const [first] = found.report?.versions ?? [];
    assert.ok(first);
    found = await store.commit(found, restored(found, first, {}, { now, keep: 3 }));
    assert.deepEqual(
      found.report?.versions.map(({ version, restored }) => [version, restored]),
      [
        [1, undefined],
        [2, undefined],
        [3, 1],
      ],
    );
    assert.equal(await textOf(store, found), "one");
    found = await change(store, found, "four", 3);
    // version 1 is gone, its content is not: version 3 shares it
    assert.equal(await textOf(store, found, 3), "one");
    assert.equal(filesOf(store).filter((file) => file.startsWith("c-")).length, 3);
    const gone = await store.content(NAME, first);
    assert.deepEqual(gone && new TextDecoder().decode(gone), "one");
    const [, second] = (await store.find(NAME)).report?.versions ?? [];
    assert.ok(second);
    found = await change(store, found, "five", 1);
    assert.equal(await store.content(NAME, second), undefined, "a version that was removed");
    assert.deepEqual(await store.find(NAME), found);
  });
});

test("sharing, the trash and back change nothing else", async () => {
  await withStore(async (store) => {
    const first = await upload(store, NAME, "one");
    const shared = await store.commit(first, shown(first, true));
    const inTrash = await store.commit(shared, trashed(shared, now));
    assert.equal((await store.find(NAME)).report?.trashedAt, now.toISOString());
    const back = await store.commit(inTrash, untrashed(inTrash));
    assert.deepEqual(back.report, { ...first.report, shared: true, sharedFrom: 1 });
    assert.equal(await textOf(store, back), "one");
  });
});

test("a report removed for good leaves no content, no owner, and a free name", async () => {
  await withStore(async (store) => {
    const found = await change(store, await upload(store, NAME, "one"), "two");
    await store.commit(found, undefined);
    const free = await store.find(NAME);
    assert.equal(free.report, undefined);
    assert.equal(free.unread, undefined);
    const files = filesOf(store);
    assert.equal(files.length, 1);
    assert.ok(!readFileSync(join(store.folder(NAME), files[0] ?? ""), "utf8").includes("Anna"));
    const next = await upload(store, NAME, "another");
    assert.equal(next.report?.versions.at(-1)?.version, 1);
  });
});

test("of two changes at once the second is refused and leaves nothing", async () => {
  await withStore(async (store, dir) => {
    const other = await UploadStore.open(dir, LIMITS);
    const found = await upload(store, NAME, "one");
    const results = await Promise.allSettled([
      change(store, found, "from the first"),
      change(other, found, "from the second"),
    ]);
    const refused = results.filter((result) => result.status === "rejected");
    assert.equal(refused.length, 1);
    assert.ok(refused[0]?.reason instanceof ReportConflict);
    const newest = await store.find(NAME);
    assert.equal(newest.report?.versions.length, 2);
    assert.equal(filesOf(store).filter((file) => file.startsWith("c-")).length, 2);
    const created = await Promise.allSettled(
      [store, other].map((each) => upload(each, "new", "one")),
    );
    assert.equal(created.filter(({ status }) => status === "fulfilled").length, 1);
  });
});

test("a writer that comes late is refused, also when the states it knew are gone", async () => {
  await withStore(async (store) => {
    const free = await store.find(NAME);
    const old = await upload(store, NAME, "one");
    let found = old;
    for (let version = 2; version < 12; version += 1) {
      found = await change(store, found, String(version));
    }
    assert.ok(!existsSync(join(store.folder(NAME), "000002.json")), "its number is free again");
    await assert.rejects(change(store, old, "late"), ReportConflict);
    await assert.rejects(store.commit(old, trashed(old, now)), ReportConflict);
    assert.deepEqual(await store.find(NAME), found);
    // a report removed for good and made anew: neither its late change nor its late start counts
    await store.commit(found, undefined);
    const anew = await upload(store, NAME, "anew");
    for (const late of [free, old, found]) {
      await assert.rejects(store.commit(late, old.report), ReportConflict);
      assert.deepEqual(await store.find(NAME), anew);
      assert.equal(await textOf(store, anew), "anew");
    }
  });
});

test("a full store refuses new content only, and has room again once some is removed", async () => {
  await withStore(async (store, dir) => {
    let found = await change(store, await upload(store, NAME, LONG), LONG);
    const full = (error: unknown) => error instanceof StoreFull && error.limit === "bytes";
    await assert.rejects(change(store, found, LONG), full);
    await assert.rejects(change(await UploadStore.open(dir, LIMITS_TWO), found, LONG), full);
    assert.deepEqual(await store.find(NAME), found);
    assert.equal(filesOf(store).length, 4, "nothing of the refused content stays");
    found = await store.commit(found, shown(found, true));
    found = await store.commit(found, trashed(found, now));
    await store.commit(found, undefined);
    await upload(store, "other", LONG);
  }, LIMITS_TWO);
  await withStore(async (store, dir) => {
    const first = await upload(store, "a", "1");
    const full = (error: unknown) => error instanceof StoreFull && error.limit === "reports";
    await assert.rejects(upload(store, "b", "1"), full);
    const second = await change(store, first, "2");
    await store.commit(second, undefined);
    await upload(store, "b", "1");
    await assert.rejects(upload(await UploadStore.open(dir, LIMITS_ONE), "a", "1"), full);
  }, LIMITS_ONE);
});

/** A content beside which the states hardly count, and the room for two of them. */
const LONG = "x".repeat(100_000);
const LIMITS_TWO = { bytes: 250_000, reports: 100 };
const LIMITS_ONE = { bytes: 100_000, reports: 1 };

test("uploads at the same time never pass the limit together", async () => {
  await withStore(async (store) => {
    const results = await Promise.allSettled(
      ["a", "b", "c", "d", "e"].map((name) => upload(store, name, LONG)),
    );
    assert.equal(results.filter(({ status }) => status === "fulfilled").length, 2);
  }, LIMITS_TWO);
});

test("a start without the operator's folder makes none in its place", async () => {
  await withStore(async (store, dir) => {
    await upload(store, NAME, "one");
    const missing = join(dir, "missing");
    await assert.rejects(UploadStore.open(missing, LIMITS), { code: "ENOENT" });
    assert.ok(!existsSync(missing));
  });
});

test("a volume that is gone is an error, never a store without reports", async () => {
  await withStore(async (store, dir) => {
    const found = await upload(store, NAME, "one");
    renameSync(join(dir, "uploaded-reports"), join(dir, "elsewhere"));
    const missing = { code: "ENOENT" };
    await assert.rejects(store.find(NAME), missing);
    await assert.rejects(store.all(), missing);
    await assert.rejects(store.commit(found, shown(found, true)), missing);
    const free = { name: "new", number: 0, id: "", at: "" };
    await assert.rejects(store.commit(free, found.report), missing);
    assert.ok(!existsSync(join(dir, "uploaded-reports")), "it makes no second store in its place");
    renameSync(join(dir, "elsewhere"), join(dir, "uploaded-reports"));
    assert.equal(await textOf(store, await store.find(NAME)), "one");
  });
});

test("takes no name that leads out of its folder or that a route needs", async () => {
  await withStore(async (store) => {
    const wrong = [
      "",
      ".",
      "..",
      "../x",
      "a/../b",
      "/a",
      "a/",
      "a/b/c",
      "A",
      "a~b",
      "a\0",
      "versions",
    ];
    for (const name of [...wrong, "a/versions", "a".repeat(65), "a\n"]) {
      await assert.rejects(store.find(name), RangeError, JSON.stringify(name));
    }
    for (const name of ["con", "a.", "a.b/c-1_d", "versions/a", `${"a".repeat(64)}/b`]) {
      await upload(store, name, "x");
      assert.ok((await store.names()).includes(name), name);
    }
  });
});

test("the states count against the limit as well, however small the contents are", async () => {
  await withStore(
    async (store, dir) => {
      const listed = "y".repeat(30_000);
      const content = newContent(bytes("small"));
      const free = await store.find(NAME);
      const next = created(free, ANNA, false, content, listed, now);
      let found = await store.commit(free, next, content);
      for (const shared of [true, false, true]) {
        found = await store.commit(found, shown(found, shared));
      }
      // a server that starts now counts what is on the disk
      const again = await UploadStore.open(dir, { bytes: 160_000, reports: 100 });
      const other = await again.find("other");
      const more = created(other, ANNA, false, content, listed, now);
      await assert.rejects(again.commit(other, more, content), StoreFull);
    },
    { bytes: 160_000, reports: 100 },
  );
});

test("going back to a large version counts what its states take", async () => {
  await withStore(
    async (store) => {
      const wide = "y".repeat(20_000);
      const [first, second] = [newContent(bytes("one")), newContent(bytes("two"))];
      const free = await store.find(NAME);
      let found = await store.commit(free, created(free, ANNA, false, first, "", now), first);
      const next = changed(found, second, "", { now, keep: 20 });
      found = await store.commit(found, next, second);
      const [old] = found.report?.versions ?? [];
      assert.ok(old);
      const back = restored(found, old, wide, { now, keep: 20 });
      await assert.rejects(store.commit(found, back), StoreFull);
      await store.commit(found, trashed(found, now));
    },
    { bytes: 60_000, reports: 100 },
  );
});

test("lists at the same time share a reading that began after they were asked for", async () => {
  await withStore(async (store) => {
    await upload(store, "a", "one");
    const early = store.all();
    await upload(store, "b", "one");
    const late = [store.all(), store.all(), store.all()];
    const [found, ...others] = await Promise.all(late);
    assert.deepEqual(
      found?.map(({ name }) => name),
      ["a", "b"],
    );
    // the first began at once; all who asked while it ran share the next
    assert.equal(others[0], others[1]);
    assert.deepEqual(others[0], found);
    await early;
    assert.deepEqual(found[0]?.report?.listed, { text: "one" });
  });
});

test("a few large reports push no usual one out of a list", async () => {
  await withStore(
    async (store) => {
      for (let index = 0; index < 10; index += 1) {
        const content = newContent(bytes("large"));
        const free = await store.find(`a${String(index)}`);
        const listed = "y".repeat(1024 * 1024);
        await store.commit(free, created(free, ANNA, true, content, listed, now), content);
      }
      await upload(store, "z", "one");
      const all = await store.all();
      assert.equal(all.length, 11);
      assert.deepEqual(all.at(-1)?.report?.listed, { text: "one" });
      assert.equal(all.filter(({ report }) => report?.listed === undefined).length, 3);
    },
    { bytes: 1024 * 1024 * 1024, reports: 100 },
  );
});
