// The store of uploaded reports with damaged files: nothing of them is taken for whole, nobody sees more
// than before, and one report hides no other.
import assert from "node:assert/strict";
import {
  readFileSync,
  rmSync,
  symlinkSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { shown, trashed, untrashed } from "../../../../src/engine/reports/uploads/changes.ts";
import { NewerFormatError } from "../../../../src/engine/reports/uploads/state.ts";
import { ReportDamaged } from "../../../../src/engine/reports/uploads/store.ts";
import { sweep } from "../../../../src/engine/reports/uploads/sweep.ts";
import { ANNA, change, filesOf, NAME, textOf, upload, withStore } from "./own.ts";

test("a damaged newest state counts as private, and the next change repairs it", async () => {
  await withStore(async (store) => {
    let found = await upload(store, NAME, "one");
    found = await store.commit(found, shown(found, true));
    await change(store, found, "two");
    const file = join(store.folder(NAME), "000003.json");
    const good = readFileSync(file, "utf8");
    for (const damaged of ["", good.slice(0, 80), good.replace("true", "null"), "[]"]) {
      writeFileSync(file, damaged);
      const seen = await store.find(NAME);
      assert.equal(seen.unread, 1);
      assert.equal(seen.report?.shared, false, "it may have been made private since");
      assert.deepEqual(seen.report.owner, ANNA);
    }
    found = await change(store, await store.find(NAME), "three");
    // the lost version 2 keeps its number: nobody gets another content under it
    assert.deepEqual(
      found.report?.versions.map(({ version }) => version),
      [1, 3],
    );
    assert.equal((await store.find(NAME)).unread, undefined);
  });
});

test("a report none of whose states can be read hides no other, and can be removed", async () => {
  await withStore(async (store) => {
    await upload(store, "good", "one");
    await upload(store, NAME, "one");
    truncateSync(join(store.folder(NAME), "000001.json"));
    const [good, damaged] = await store.all();
    assert.equal(good?.report?.versions.length, 1);
    assert.ok(damaged);
    assert.deepEqual([damaged.report, damaged.unread], [undefined, 1]);
    await assert.rejects(upload(store, NAME, "another"), /taken/, "it is still somebody's");
    await store.commit(damaged, undefined);
    assert.equal((await store.find(NAME)).unread, undefined);
    await upload(store, NAME, "another");
  });
});

test("a damaged new report never brings back the one removed before it", async () => {
  await withStore(async (store) => {
    const found = await upload(store, NAME, "one");
    const file = (number: number) => join(store.folder(NAME), `00000${String(number)}.json`);
    const old = readFileSync(file(1));
    await store.commit(found, undefined);
    // as a server leaves it that stopped right after it wrote that the report is gone
    writeFileSync(file(1), old);
    await upload(store, NAME, "another");
    truncateSync(file(3));
    const damaged = await store.find(NAME);
    assert.deepEqual([damaged.report, damaged.unread], [undefined, 3]);
  });
});

test("a file nobody can open, or with a number no state has, stops no list", async () => {
  await withStore(async (store) => {
    const found = await upload(store, NAME, "one");
    writeFileSync(join(store.folder(NAME), "99999999999999999999.json"), "");
    assert.deepEqual(await store.find(NAME), found);
    if (process.platform === "win32") return;
    symlinkSync("nowhere", join(store.folder(NAME), "000002.json"));
    await assert.rejects(store.find(NAME), /cannot be opened/);
    assert.equal((await store.all())[0]?.unread, 1);
    const { failed } = await sweep(store, 0, new Date());
    assert.deepEqual(
      failed.map(({ name }) => name),
      [NAME],
      "the log can name it",
    );
  });
});

test("a content that is missing or changed is damaged, never another version", async () => {
  await withStore(async (store) => {
    const found = await change(store, await upload(store, NAME, "one"), "two");
    const file = join(store.folder(NAME), found.report?.versions.at(-1)?.file ?? "");
    writeFileSync(file, "TWO");
    await assert.rejects(textOf(store, found), ReportDamaged);
    rmSync(file);
    await assert.rejects(textOf(store, found), ReportDamaged);
    assert.equal(await textOf(store, found, 1), "one");
  });
});

test("a state of a newer release is left alone", async () => {
  await withStore(async (store) => {
    await upload(store, NAME, "one");
    writeFileSync(join(store.folder(NAME), "000002.json"), '{"format":2}');
    await assert.rejects(store.find(NAME), NewerFormatError);
    assert.equal((await store.all())[0]?.unread, 1, "the list still answers");
  });
});

test("a damaged report stays damaged through the trash, and loses no content by it", async () => {
  await withStore(async (store) => {
    await change(store, await upload(store, NAME, "one"), "two");
    truncateSync(join(store.folder(NAME), "000002.json"));
    let found = await store.find(NAME);
    assert.throws(() => shown(found, true), /damaged/);
    await store.commit(found, trashed(found, new Date()));
    found = await store.find(NAME);
    assert.equal(found.unread, 1);
    await store.commit(found, untrashed(found));
    found = await store.find(NAME);
    assert.equal(found.unread, 1);
    const contents = () => filesOf(store).filter((name) => name.startsWith("c-"));
    const old = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    for (const name of contents()) utimesSync(join(store.folder(NAME), name), old, old);
    await sweep(store, 0, new Date());
    assert.equal(contents().length, 2, "somebody may still rescue the second");
    found = await change(store, found, "three");
    assert.deepEqual(
      found.report?.versions.map(({ version }) => version),
      [1, 3],
    );
    assert.equal((await store.find(NAME)).unread, undefined);
  });
});
