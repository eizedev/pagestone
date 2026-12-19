// The number of the weekly rebuild of a release's image (scripts/next-image-revision.sh): one
// more than the highest <version>-r<n> on GHCR, so each rebuild gets a tag of its own that never
// moves (.github/workflows/image.yml).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../../scripts/next-image-revision.sh", import.meta.url));

function next(version: string, tags: string[]): { code: number | null; out: string } {
  const run = spawnSync("sh", [SCRIPT, version], { input: tags.join("\n"), encoding: "utf8" });
  return { code: run.status, out: run.stdout.trim() };
}

test("the first rebuild of a release is 1", () => {
  assert.deepEqual(next("0.1.0", ["0.1.0", "0.1", "latest"]), { code: 0, out: "1" });
  assert.deepEqual(next("0.1.0", []), { code: 0, out: "1" });
});

test("a later rebuild follows the highest number of its own version, counted as numbers", () => {
  const tags = ["0.1.0-r1", "0.1.0-r9", "0.1.0-r10", "0.10.0-r40", "0.1.1-r50", "x0.1.0-r60"];
  assert.deepEqual(next("0.1.0", tags), { code: 0, out: "11" });
});

test("a version that is not one is refused", () => {
  assert.equal(next("0.1.0|.*", []).code, 2);
});
