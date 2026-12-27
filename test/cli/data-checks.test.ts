// The command line refuses a blank required value and too few rows as REST and MCP do
// (test/server/data-checks.test.ts), without a value of the data.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { INCOMPLETE, VALUE } from "../engine/data-check-cases.ts";
import { pagestone } from "./run.ts";

test("validate and render refuse incomplete data with the same code, path and message", async () => {
  for (const { code, path, message, request } of INCOMPLETE) {
    for (const command of ["validate", "render"]) {
      const run = await pagestone([command, "-", "--json"], { stdin: JSON.stringify(request) });
      assert.deepEqual([run.code, run.stdout.length], [1, 0], run.stderr);
      const error = JSON.parse(run.stderr) as { code: string; message: string; path: string };
      assert.deepEqual([error.code, error.message, error.path], [code, message, path]);
      assert.ok(!run.stderr.includes(VALUE), run.stderr);
    }
  }
});

test("a file given with --data is checked as inline data is", async () => {
  for (const { code, path, message, request } of INCOMPLETE) {
    const [set] = request.data;
    assert.ok(set);
    const { content, ...rest } = set;
    const reusable = { ...request, data: [rest] };
    const folder = mkdtempSync(join(tmpdir(), "pagestone-"));
    try {
      writeFileSync(join(folder, "report.json"), JSON.stringify(reusable));
      writeFileSync(join(folder, "month.csv"), content);
      const args = ["validate", "report.json", "--data", "sales=month.csv", "--json"];
      const run = await pagestone(args, { cwd: folder });
      assert.equal(run.code, 1, run.stderr);
      const error = JSON.parse(run.stderr) as { code: string; message: string; path: string };
      assert.deepEqual([error.code, error.message, error.path], [code, message, path]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
});
