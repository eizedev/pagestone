// The decision records in docs/decisions/ pass the rules of scripts/decisions.ts, and the committed
// index is what that script writes. `npm run decisions` writes it again after a change.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  DIRECTORY,
  checkRecords,
  indexText,
  parseRecords,
  readRecords,
} from "../../scripts/decisions.ts";

const SOURCE = "Source: [#1](https://github.com/eizedev/pagestone/issues/1)";

interface Fields {
  title?: string;
  status?: string;
  date?: string;
  extra?: string;
  heading?: string;
  body?: string;
}

/** A record's text with the given front matter, heading and body. */
function record(number: string, fields: Fields = {}): string {
  const { title = "A decision", status = "accepted", date = "2026-12-16", extra = "" } = fields;
  const { heading = `# ${number} ${title}`, body = SOURCE } = fields;
  return `---\ntitle: ${title}\ndescription: What it decides.\nstatus: ${status}\ndate: ${date}\n${extra}---\n\n${heading}\n\n${body}\n`;
}

const problems = (files: Record<string, string>) => checkRecords(parseRecords(files));

test("every decision record passes the rules", () => {
  const records = parseRecords(readRecords());
  assert.ok(records.length > 0, "docs/decisions/ holds no record");
  assert.deepEqual(checkRecords(records), []);
});

test("the committed index is what scripts/decisions.ts writes (npm run decisions)", () => {
  const committed = readFileSync(new URL("index.md", DIRECTORY), "utf8");
  assert.equal(committed, indexText(parseRecords(readRecords())));
});

test("the index lists each record with its number, title, status and date", () => {
  const files = {
    "0001-a.md": record("0001"),
    "0002-b.md": record("0002", { title: "Another one", status: "proposed", date: "2026-12-20" }),
  };
  const index = indexText(parseRecords(files));
  assert.ok(index.includes("| [0001](0001-a.md) | A decision | accepted | 2026-12-16 |"));
  assert.ok(index.includes("| [0002](0002-b.md) | Another one | proposed | 2026-12-20 |"));
  // a changed status or date changes the index, so the committed one is stale until it is written
  const changed = { ...files, "0001-a.md": record("0001", { status: "superseded" }) };
  assert.notEqual(indexText(parseRecords(changed)), index);
});

test("a record without title, description, status or date is refused", () => {
  const text = record("0001");
  for (const key of ["title", "description", "status", "date"]) {
    const without = text.replace(new RegExp(`^${key}: .*\\n`, "m"), "");
    assert.ok(
      problems({ "0001-a.md": without }).includes(`0001-a.md: the front matter has no ${key}`),
      key,
    );
  }
  assert.ok(problems({ "0001-a.md": "# 0001 A decision\n" }).length > 0, "no front matter");
});

test("a status other than accepted, proposed or superseded is refused", () => {
  assert.deepEqual(problems({ "0001-a.md": record("0001", { status: "done" }) }), [
    '0001-a.md: status "done" is none of accepted, proposed, superseded',
  ]);
  for (const status of ["accepted", "proposed"]) {
    assert.deepEqual(problems({ "0001-a.md": record("0001", { status }) }), [], status);
  }
});

test("a superseded record names its successor, and both link each other", () => {
  const old = (body: string) =>
    record("0001", {
      status: "superseded",
      extra: "superseded_by: 0002-b.md\n",
      body: `${SOURCE} ${body}`,
    });
  const next = (body: string) => record("0002", { body: `${SOURCE} ${body}` });
  assert.deepEqual(
    problems({ "0001-a.md": old("[0002](0002-b.md)"), "0002-b.md": next("[0001](0001-a.md)") }),
    [],
  );
  assert.deepEqual(problems({ "0001-a.md": record("0001", { status: "superseded" }) }), [
    '0001-a.md: superseded, but superseded_by names no record ("")',
  ]);
  assert.deepEqual(problems({ "0001-a.md": old(""), "0002-b.md": next("") }), [
    "0001-a.md: superseded by 0002-b.md, but does not link it",
    "0002-b.md: supersedes 0001-a.md, but does not link it",
  ]);
  assert.deepEqual(
    problems({ "0001-a.md": record("0001", { extra: "superseded_by: 0002-b.md\n" }) }),
    ['0001-a.md: superseded_by is set, but the status is "accepted"'],
  );
});

test("a number used by two records is refused", () => {
  assert.deepEqual(problems({ "0001-a.md": record("0001"), "0001-b.md": record("0001") }), [
    "0001-b.md: number 0001 is taken by 0001-a.md",
  ]);
});

test("a bad file name, date, heading or a missing source link is refused", () => {
  assert.deepEqual(problems({ "1-a.md": record("0001") }), [
    "1-a.md: name it NNNN-<slug>.md, lowercase",
  ]);
  assert.deepEqual(problems({ "0001-a.md": record("0001", { date: "16.12.2026" }) }), [
    '0001-a.md: date "16.12.2026" is not YYYY-MM-DD',
  ]);
  assert.deepEqual(problems({ "0001-a.md": record("0001", { heading: "# Another title" }) }), [
    '0001-a.md: the heading is "Another title", expected "# 0001 A decision"',
  ]);
  assert.deepEqual(problems({ "0001-a.md": record("0001", { body: "No link." }) }), [
    "0001-a.md: links no issue or pull request of https://github.com/eizedev/pagestone",
  ]);
});

test("a record with Windows line endings reads like one with LF", () => {
  assert.deepEqual(problems({ "0001-a.md": record("0001").replace(/\n/g, "\r\n") }), []);
});
