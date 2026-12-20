// The quick start works from the installed package alone: its first request is on the page, as a
// file the shell writes, and the commands after it use that file. The request passes validate, which
// reads its data set and renders its blocks without printing.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { read } from "../engine/docs-pages.ts";
import { pagestone, scratch } from "./run.ts";

const PAGE = "docs/getting-started/quick-start.md";

test("the quick start writes its first request, and that request is valid", async () => {
  const page = await read(PAGE);
  const request = /```bash\ncat > report\.json <<'EOF'\n([\s\S]*?)\nEOF\n```/.exec(page)?.[1];
  assert.ok(request, `${PAGE} has no request written with cat > report.json`);
  const { dir, remove } = scratch();
  try {
    writeFileSync(join(dir, "report.json"), request);
    const result = await pagestone(["validate", "report.json"], { cwd: dir });
    assert.equal(result.code, 0, result.stderr);
  } finally {
    remove();
  }
});

test("the quick start's commands use the request it writes, not a file of the repository", async () => {
  const page = await read(PAGE);
  assert.doesNotMatch(page, /examples\/\w+\.json/);
  assert.match(page, /pagestone render report\.json/);
  assert.match(page, /--json @report\.json/);
});
