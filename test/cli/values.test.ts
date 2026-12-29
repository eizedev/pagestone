// Named values on the command line: which source of a value wins, and what a wrong option says.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { pagestone } from "./run.ts";

let folder = "";
before(() => {
  folder = mkdtempSync(join(tmpdir(), "pagestone-"));
  const names = ["a", "b", "c"];
  const request = {
    schemaVersion: 1,
    // only the right one of the three is a number
    values: { a: 1, b: "request", c: "request" },
    report: {
      schemaVersion: 1,
      values: names.map((name) => ({ name, type: "number" })),
      sections: [{ blocks: [{ type: "heading", text: "{{a}} {{b}} {{c}}" }] }],
    },
  };
  writeFileSync(join(folder, "report.json"), JSON.stringify(request));
  writeFileSync(join(folder, "values.json"), JSON.stringify({ b: 2, c: "file" }));
  writeFileSync(join(folder, "list.json"), "[1]");
  writeFileSync(join(folder, "broken.json"), "{");
  writeFileSync(join(folder, "empty.json"), "");
});
after(() => {
  rmSync(folder, { recursive: true, force: true });
});

const validate = async (...args: string[]) => {
  const run = await pagestone(["validate", "report.json", "--json", ...args], { cwd: folder });
  const problem = run.stderr === "" ? {} : (JSON.parse(run.stderr) as Record<string, unknown>);
  const errors = (problem.errors ?? []) as { code: string; path: string }[];
  return { exit: run.code, code: problem.code, message: problem.message, errors };
};

test("--value wins over --values, and the file over the request, name by name", async () => {
  assert.equal((await validate("--values", "values.json", "--value", "c=3")).exit, 0);
  const { exit, code, errors } = await validate("--values", "values.json");
  assert.deepEqual([exit, code], [1, "request-invalid"]);
  assert.deepEqual(
    errors.map((error) => [error.code, error.path]),
    [["value-type", "/values/c"]],
  );
});

test("a --value without a name, or twice, is wrong usage and repeats no value", async () => {
  for (const args of [["=secret"], ["secret"], ["c=secret", "--value", "c=3"]]) {
    const { exit, code, message } = await validate("--value", ...args);
    assert.deepEqual([exit, code], [2, "usage-error"]);
    assert.doesNotMatch(String(message), /secret/);
  }
});

test("a --values file that is missing, no JSON or no object fails with its code", async () => {
  const outcome = async (file: string) => {
    const { exit, code } = await validate("--values", file);
    return [exit, code];
  };
  assert.deepEqual(await outcome("none.json"), [3, "file-not-found"]);
  assert.deepEqual(await outcome("broken.json"), [1, "request-syntax"]);
  assert.deepEqual(await outcome("list.json"), [1, "request-invalid"]);
  const { code, message } = await validate("--values", "empty.json");
  assert.deepEqual([code, message], ["request-syntax", "empty.json is empty: it holds no values."]);
});

test("a second --values is wrong usage", async () => {
  const { exit, code } = await validate("--values", "values.json", "--values", "values.json");
  assert.deepEqual([exit, code], [2, "usage-error"]);
});
