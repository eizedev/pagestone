// The command line refuses a blank required value and too few rows as REST and MCP do
// (test/server/data-checks.test.ts), without a value of the data.
import assert from "node:assert/strict";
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
