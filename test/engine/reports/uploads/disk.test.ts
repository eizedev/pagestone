// The files of the store of uploaded reports: one name for one writer, and the check of a volume before it
// takes an upload.
import assert from "node:assert/strict";
import { chmodSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { nameOnce, volumeProblem } from "../../../../src/engine/reports/uploads/disk.ts";
import { inFolder, upload, withStore } from "./own.ts";

test("a name is given once, and a lost answer is no second writer", async () => {
  await inFolder(async (dir) => {
    const [a, b, target] = ["a", "b", "target"].map((name) => join(dir, name)) as [
      string,
      string,
      string,
    ];
    writeFileSync(a, "from a");
    writeFileSync(b, "from b");
    assert.equal(await nameOnce(a, target, "from a"), true);
    assert.equal(await nameOnce(b, target, "from b"), false);
    // the volume made the link, and says it exists already
    assert.equal(await nameOnce(a, target, "from a"), true);
    assert.equal(readFileSync(target, "utf8"), "from a");
  });
});

test("a good volume passes and keeps nothing of the check", async () => {
  await inFolder(async (dir) => {
    assert.equal(await volumeProblem(dir), undefined);
    assert.deepEqual(readdirSync(dir), []);
  });
});

const root = process.getuid?.() === 0 || process.platform === "win32";

test(
  "a read-only volume says what it cannot do, and its reports can still be read",
  { skip: root },
  async () => {
    await withStore(async (store, dir) => {
      const found = await upload(store, "a", "one");
      const folders = [store.passage, store.folder("a"), join(dir, "uploaded-reports")];
      for (const folder of folders) chmodSync(folder, 0o500);
      try {
        assert.equal(await store.problem(), "It cannot write a file: EACCES.");
        assert.deepEqual(await store.find("a"), found);
        await assert.rejects(store.commit(found, undefined), { code: "EACCES" });
        assert.deepEqual(await store.find("a"), found);
      } finally {
        for (const folder of folders) chmodSync(folder, 0o700);
      }
    });
  },
);
