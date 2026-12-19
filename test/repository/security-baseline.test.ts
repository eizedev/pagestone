// docs/security.md lists each security promise with the code that enforces it and the test that
// proves it. These tests keep that list true: every path it names exists, and every test title it
// quotes starts a string in that file, the title of a test or suite or the part a generated title
// is built from. A renamed or deleted test fails here, so the promise
// cannot lose its proof without the page saying so.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const page = readFileSync(new URL("docs/security.md", root), "utf8");

/** The rows of the page's tables, without their header and separator rows. */
const rows = page
  .split("\n")
  .filter(
    (line) => line.startsWith("| ") && !line.startsWith("| Promise") && !line.startsWith("| ---"),
  );

/** A code span that names a file of the repository, such as `src/engine/job.ts`. */
const isPath = (span: string) => /^[\w.]+\/\S+\.\w+$/.test(span);

/** Every code span in a cell, in order. */
const spans = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? "");

const cells = (row: string) => row.split(" | ").map((cell) => cell.replace(/^\| | \|$/g, ""));

test("the page has a row for each area it promises", () => {
  assert.ok(rows.length >= 30, `only ${String(rows.length)} rows found in docs/security.md`);
  for (const row of rows) assert.equal(cells(row).length, 3, row);
});

test("every file a row names as enforcing or proving a promise exists", () => {
  for (const row of rows) {
    const [, enforced = "", proved = ""] = cells(row);
    for (const path of [...spans(enforced), ...spans(proved)].filter(isPath)) {
      assert.ok(existsSync(new URL(path, root)), `${path} does not exist`);
    }
  }
});

test("every test title a row quotes starts a test in the file before it", () => {
  let quoted = 0;
  for (const row of rows) {
    const proved = cells(row)[2] ?? "";
    // "`file`: `title`, `title`; `file`: `title`" - each title belongs to the last file before it
    let file = "";
    for (const span of spans(proved)) {
      if (isPath(span)) {
        file = span.endsWith(".test.ts") ? span : "";
        continue;
      }
      assert.ok(file, `${span} names no test file before it`);
      const source = readFileSync(new URL(file, root), "utf8");
      // A title starts a string, or follows the placeholder a generated title begins with.
      const starts = ['"', "'", "`", "} ", "}: "].map((before) => `${before}${span}`);
      assert.ok(
        starts.some((start) => source.includes(start)),
        `${file} has no test title that starts with "${span}"`,
      );
      quoted += 1;
    }
  }
  assert.ok(quoted >= 30, `only ${String(quoted)} test titles quoted`);
});
