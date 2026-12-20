// docs/security.md lists each security promise with the code that enforces it and the test that
// proves it. These tests keep that list true: every path it names exists, every row names a test,
// and every test title it quotes is the title of a test or suite in the file before it, whole or
// up to a comma or colon. A renamed or deleted test fails here, so a promise cannot lose its proof
// unseen. A title quoted up to a comma also matches a sibling that starts the same way, such as
// "svg sanitiser" and "svg sanitiser, refused": quote the whole title where that matters.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const page = readFileSync(new URL("docs/security.md", root), "utf8");

const HEADER = "| Promise | Enforced in | Proved by |";

/** The rows of the page's promise tables, each as its three cells. */
const rows = page
  .split(/\n(?=## )/)
  .flatMap((section) => {
    const table = section.split(`\n${HEADER}\n`)[1];
    return table === undefined
      ? []
      : table.split("\n").filter((line) => line.startsWith("| ") && !line.startsWith("| ---"));
  })
  .map((row) => row.replace(/^\| | \|$/g, "").split(" | "));

/** A code span that names a file of the repository, such as `src/engine/job.ts`. */
const isPath = (span: string) => span.includes("/") && !span.includes(" ");

/** Every code span in a cell, in order. */
const spans = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? "");

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whether a test or suite in the source has this title, whole or up to a comma or colon. A
 * generated title may begin with a placeholder, as in `${name}: the error holds no value`.
 */
function hasTitle(source: string, title: string): boolean {
  const start = String.raw`\b(?:test|suite|describe|it)\(\s*(?:"|'|\x60(?:\$\{[^}]+\}:? )?)`;
  const end = String.raw`(?:["'\x60]|,|:)`;
  return new RegExp(start + escape(title) + end).test(source);
}

test("the page has its promise tables, three cells in each row", () => {
  assert.ok(rows.length >= 30, `only ${String(rows.length)} rows found in docs/security.md`);
  for (const row of rows) assert.equal(row.length, 3, row.join(" | "));
});

test("a title is taken whole or up to a comma, never as a shorter start", () => {
  const source = 'suite("svg sanitiser, refused", () => {\n  test(`${name}: holds no value`, f);';
  assert.ok(hasTitle(source, "svg sanitiser"));
  assert.ok(hasTitle(source, "svg sanitiser, refused"));
  assert.ok(hasTitle(source, "holds no value"));
  assert.ok(!hasTitle(source, "svg"));
  assert.ok(!hasTitle('assert.ok(x, "svg sanitiser")', "svg sanitiser"));
});

test("every file a row names as enforcing or proving a promise exists", () => {
  for (const [, enforced = "", proved = ""] of rows) {
    for (const path of [...spans(enforced), ...spans(proved)].filter(isPath)) {
      assert.ok(existsSync(new URL(path, root)), `${path} does not exist`);
    }
  }
});

test("every row names a test, and every title it quotes is a test's in the file before it", () => {
  for (const [promise = "", , proved = ""] of rows) {
    // "`file`: `title`, `title`; `file`: `title`" - each title belongs to the last file before it
    let file = "";
    let titles = 0;
    for (const span of spans(proved)) {
      if (isPath(span)) {
        file = span.endsWith(".test.ts") ? span : "";
        continue;
      }
      assert.ok(file, `${span} names no test file before it`);
      const source = readFileSync(new URL(file, root), "utf8");
      assert.ok(hasTitle(source, span), `${file} has no test or suite titled "${span}"`);
      titles += 1;
    }
    assert.ok(titles > 0, `no test for: ${promise}`);
  }
});
