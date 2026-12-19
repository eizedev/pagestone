// A process's folders in the temporary folder: those of processes that no longer run go, and a
// folder this process makes stays while another start removes the left ones at the same time.
// The test runs in a temporary folder of its own.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  createProcessFolder,
  removeFolder,
  removeLeftFolders,
} from "../../../src/engine/util/process-folders.ts";

// os.tmpdir() reads TMPDIR on every call
const temp = mkdtempSync(join(tmpdir(), "pagestone-process-folders-"));
process.env.TMPDIR = temp;
after(() => {
  rmSync(temp, { recursive: true, force: true });
});

test("a folder being made stays while the left folders are removed", async () => {
  for (let round = 0; round < 50; round += 1) {
    const [made] = await Promise.all([
      createProcessFolder("report-jobs"),
      removeLeftFolders("report-jobs"),
      removeLeftFolders("report-jobs"),
    ]);
    assert.ok(existsSync(made), `round ${String(round)}`);
    await removeFolder(made);
  }
});
