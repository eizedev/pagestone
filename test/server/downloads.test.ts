// The download keys of the PDFs the MCP tools link (src/server/jobs/downloads.ts): valid for an
// hour and never past their job, gone with their job, and a job's newest keys push out only its
// own oldest one, so one client asking for links again and again leaves others' links valid.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DownloadKeys } from "../../src/server/jobs/downloads.ts";

test("opens its job until an hour passes or the job ends", () => {
  let now = 0;
  const keys = new DownloadKeys(() => now);
  const { key, until } = keys.issue("a", 30 * 60 * 1000);
  assert.equal(until, 30 * 60 * 1000);
  assert.equal(keys.resolve(key), "a");
  now = until;
  assert.equal(keys.resolve(key), undefined);
  const long = keys.issue("b");
  assert.equal(long.until, now + 60 * 60 * 1000);
  keys.forget("b");
  assert.equal(keys.resolve(long.key), undefined);
});

test("keeps the three newest keys of a job, and the keys of other jobs", () => {
  const keys = new DownloadKeys(() => 0);
  const other = keys.issue("b").key;
  const own = [1, 2, 3, 4].map(() => keys.issue("a").key);
  assert.deepEqual(
    own.map((key) => keys.resolve(key)),
    [undefined, "a", "a", "a"],
  );
  assert.equal(keys.resolve(other), "b");
});
