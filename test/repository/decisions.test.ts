// The decision records in docs/decisions/ pass the rules of scripts/decisions.ts, and the committed
// index is what that script writes. `npm run decisions` writes it again after a change.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  END,
  QUOTE_WHEN,
  START,
  checkRecords,
  indexText,
  parseRecords,
  readIndex,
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
  const committed = readIndex();
  const written = indexText(committed, parseRecords(readRecords()));
  assert.equal(committed, written, "docs/decisions/index.md is stale: run npm run decisions");
});

// A page with the marker comments around a table, as index.md has them.
const PAGE = (table: string) =>
  `# Decisions\n\nProse.\n\n${START}\n\n${table}\n\n${END}\n\nMore prose.\n`;

test("the table lists each record with its number, title, status and date; the prose stays", () => {
  const files = {
    "0001-a.md": record("0001"),
    "0002-b.md": record("0002", { title: "A | B", status: "proposed", date: "2026-12-20" }),
  };
  const table = [
    "| Number | Decision | Status | Date |",
    "| --- | --- | --- | --- |",
    "| [0001](0001-a.md) | A decision | accepted | 2026-12-16 |",
    "| [0002](0002-b.md) | A \\| B | proposed | 2026-12-20 |",
  ].join("\n");
  assert.equal(indexText(PAGE("old table"), parseRecords(files)), PAGE(table));
  // written again, nothing changes
  assert.equal(indexText(PAGE(table), parseRecords(files)), PAGE(table));
});

test("an index whose table lags behind a record's status is stale", () => {
  const files = { "0001-a.md": record("0001") };
  const current = indexText(PAGE(""), parseRecords(files));
  const changed = { "0001-a.md": record("0001", { status: "proposed" }) };
  assert.notEqual(indexText(current, parseRecords(changed)), current);
});

test("an index without the marker comments is refused", () => {
  assert.throws(() => indexText("# Decisions\n", []), /needs the comments/);
  assert.throws(() => indexText(`${END}\n${START}\n`, []), /needs the comments/);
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
  assert.deepEqual(
    problems({ "0001-a.md": `# 0001 A decision\n\n${SOURCE}\n` }),
    ["title", "description", "status", "date"].map(
      (key) => `0001-a.md: the front matter has no ${key}`,
    ),
  );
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
  // a link with ./ or to a section counts too
  assert.deepEqual(
    problems({
      "0001-a.md": old("[0002](./0002-b.md)"),
      "0002-b.md": next("[0001](0001-a.md#decision-outcome)"),
    }),
    [],
  );
  assert.deepEqual(problems({ "0001-a.md": record("0001", { status: "superseded" }) }), [
    '0001-a.md: superseded, but superseded_by ("") is not the file name of another record here, such as 0003-a-new-decision.md',
  ]);
  assert.deepEqual(problems({ "0001-a.md": old(""), "0002-b.md": next("") }), [
    "0001-a.md: superseded by 0002-b.md, but has no link [text](0002-b.md)",
    "0002-b.md: supersedes 0001-a.md, but has no link [text](0001-a.md)",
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
    '0001-a.md: date "16.12.2026" is not a day as YYYY-MM-DD',
  ]);
  assert.deepEqual(problems({ "0001-a.md": record("0001", { date: "2026-13-45" }) }), [
    '0001-a.md: date "2026-13-45" is not a day as YYYY-MM-DD',
  ]);
  assert.deepEqual(problems({ "0001-a.md": record("0001", { heading: "# Another title" }) }), [
    '0001-a.md: the heading is "Another title", expected "# 0001 A decision"',
  ]);
  assert.deepEqual(problems({ "0001-a.md": record("0001", { body: "No link." }) }), [
    "0001-a.md: links no issue or pull request of https://github.com/eizedev/pagestone",
  ]);
});

test("front matter that YAML would read differently is refused", () => {
  // a plain value gets the rule for quotes; a quoted or block value, which quotes do not mend, not
  const unreadable = (line: string, quotesHelp: boolean) =>
    `0001-a.md: the front matter line "${line}" is not key: value on one line, as plain text or in double quotes without \\ or ".${quotesHelp ? ` ${QUOTE_WHEN}` : ""}`;
  const lines: [string, boolean][] = [
    ["title: 'A decision'", true],
    ["description: >", false],
    ["title: >faster", true],
    ["status: accepted # ok", true],
    ["title: A: B", true],
    ["title: A:", true],
    ["title: [a, b]", true],
    ["title: `code`", true],
    ["title: &a x", true],
    ["status: true", true],
    ["status: Null", true],
    ['title: "say \\"hi\\""', false],
  ];
  for (const [line, quotesHelp] of lines) {
    const text = record("0001").replace("---\n\n", `${line}\n---\n\n`);
    assert.ok(problems({ "0001-a.md": text }).includes(unreadable(line, quotesHelp)), line);
  }
  const twice = record("0001").replace("---\n\n", "date: 2026-12-16\n---\n\n");
  assert.ok(
    problems({ "0001-a.md": twice }).includes("0001-a.md: the front matter sets date twice"),
  );
  const quoted = record("0001", { title: '"`A`: decision"', heading: "# 0001 `A`: decision" });
  assert.deepEqual(problems({ "0001-a.md": quoted }), []);
});

test("a record cannot supersede itself", () => {
  const self = record("0001", {
    status: "superseded",
    extra: "superseded_by: 0001-a.md\n",
    body: `${SOURCE} [0001](0001-a.md)`,
  });
  assert.deepEqual(problems({ "0001-a.md": self }), [
    '0001-a.md: superseded, but superseded_by ("0001-a.md") is not the file name of another record here, such as 0003-a-new-decision.md',
  ]);
});

test("a record with Windows line endings reads like one with LF", () => {
  assert.deepEqual(problems({ "0001-a.md": record("0001").replace(/\n/g, "\r\n") }), []);
});
