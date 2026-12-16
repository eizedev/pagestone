// The index of the decision records, written from their front matter, and the rules every record
// passes. Run `npm run decisions` after adding a record or changing its status: it checks the
// records and writes docs/decisions/index.md. test/repository/decisions.test.ts fails when a record
// breaks a rule below or when the committed index differs from what this script writes.
//
// The rules come from record 0001: a record is docs/decisions/NNNN-<slug>.md, its front matter
// holds title, description, status and date (superseded_by once it is replaced), its heading is its
// number and title, it links its issue or pull request, and a superseded record and its successor
// link each other.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);

/** The folder of the records and the index. */
export const DIRECTORY = new URL("docs/decisions/", root);

/** The repository's web address, from package.json ("git+https://github.com/<owner>/<repo>.git"). */
const REPOSITORY = (
  JSON.parse(readFileSync(new URL("package.json", root), "utf8")) as {
    repository: { url: string };
  }
).repository.url
  .replace(/^git\+/, "")
  .replace(/\.git$/, "");

/** What each status means. Record 0001 and AGENTS.md say the same. */
const STATUSES: Readonly<Record<string, string>> = Object.freeze({
  accepted: "binding",
  proposed: "context",
  superseded: "history",
});

/** A record's file name: four digits, a dash, a lowercase slug. */
const FILE = /^(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;

const FRONT_MATTER = /^---\n([\s\S]*?)\n---\n/;

const REQUIRED = ["title", "description", "status", "date"] as const;

export interface DecisionRecord {
  file: string;
  /** The four digits of the file name, or "" when the name does not fit. */
  number: string;
  /** The front matter as plain strings, quotes taken off. */
  fields: Record<string, string>;
  text: string;
}

/** The front matter of a Markdown text as key/value strings. Empty when there is none. */
function frontMatter(text: string): Record<string, string> {
  const fields: Record<string, string> = {};
  const block = FRONT_MATTER.exec(text)?.[1] ?? "";
  for (const line of block.split("\n")) {
    const pair = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (pair?.[1] !== undefined && pair[2] !== undefined) {
      fields[pair[1]] = pair[2].replace(/^"(.*)"$/, "$1");
    }
  }
  return fields;
}

/** The records of a folder (file name to text), sorted by file name. The index is left out. */
export function parseRecords(files: Record<string, string>): DecisionRecord[] {
  return Object.entries(files)
    .filter(([file]) => file !== "index.md")
    .map(([file, raw]) => {
      const text = raw.replace(/\r\n/g, "\n");
      return { file, number: FILE.exec(file)?.[1] ?? "", fields: frontMatter(text), text };
    })
    .sort((a, b) => a.file.localeCompare(b.file));
}

/** A field of the front matter, or "" when it is missing. */
const field = (record: DecisionRecord, key: string) =>
  Object.hasOwn(record.fields, key) ? (record.fields[key] ?? "") : "";

/** The problems of one record on its own: its name, front matter, heading and source link. */
function checkRecord(record: DecisionRecord): string[] {
  const { file } = record;
  if (!record.number) return [`${file}: name it NNNN-<slug>.md, lowercase`];
  const problems = REQUIRED.filter((key) => !field(record, key)).map(
    (key) => `${file}: the front matter has no ${key}`,
  );
  const status = field(record, "status");
  if (status && !Object.hasOwn(STATUSES, status)) {
    problems.push(`${file}: status "${status}" is none of ${Object.keys(STATUSES).join(", ")}`);
  }
  const date = field(record, "date");
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    problems.push(`${file}: date "${date}" is not YYYY-MM-DD`);
  }
  const heading = /^# (.+)$/m.exec(record.text.replace(FRONT_MATTER, ""))?.[1] ?? "";
  const wanted = `${record.number} ${field(record, "title")}`;
  if (heading !== wanted) {
    problems.push(`${file}: the heading is "${heading}", expected "# ${wanted}"`);
  }
  if (!new RegExp(`${REPOSITORY.replace(/\./g, "\\.")}/(issues|pull)/\\d+`).test(record.text)) {
    problems.push(`${file}: links no issue or pull request of ${REPOSITORY}`);
  }
  return problems;
}

/** A superseded record names its successor in superseded_by, and both link each other. */
function checkSuperseded(record: DecisionRecord, byFile: Map<string, DecisionRecord>): string[] {
  const { file } = record;
  const status = field(record, "status");
  const successor = field(record, "superseded_by");
  if (status !== "superseded") {
    return successor ? [`${file}: superseded_by is set, but the status is "${status}"`] : [];
  }
  const next = byFile.get(successor);
  if (!next) return [`${file}: superseded, but superseded_by names no record ("${successor}")`];
  const problems: string[] = [];
  if (!record.text.includes(`(${next.file})`)) {
    problems.push(`${file}: superseded by ${next.file}, but does not link it`);
  }
  if (!next.text.includes(`(${file})`)) {
    problems.push(`${next.file}: supersedes ${file}, but does not link it`);
  }
  return problems;
}

/** Each number names one record. */
function checkNumbers(records: DecisionRecord[]): string[] {
  const seen = new Map<string, string>();
  const problems: string[] = [];
  for (const { file, number } of records) {
    const first = seen.get(number);
    if (number && first) problems.push(`${file}: number ${number} is taken by ${first}`);
    else seen.set(number, file);
  }
  return problems;
}

/** What is wrong with the records, one message each. An empty list means every record passes. */
export function checkRecords(records: DecisionRecord[]): string[] {
  const byFile = new Map(records.map((r) => [r.file, r]));
  return [
    ...records.flatMap((r) => [...checkRecord(r), ...checkSuperseded(r, byFile)]),
    ...checkNumbers(records),
  ];
}

/** The text of docs/decisions/index.md. */
export function indexText(records: DecisionRecord[]): string {
  const rows = records.map(
    (r) =>
      `| [${r.number}](${r.file}) | ${field(r, "title").replace(/\|/g, "\\|")} | ${field(r, "status")} | ${field(r, "date")} |`,
  );
  const statuses = Object.entries(STATUSES).map(
    ([status, meaning]) => `- **${status}**: ${meaning}`,
  );
  return `---
title: Decisions
description: The decision records of Pagestone - each lasting decision with its reason, and what is binding.
---

<!-- Written by scripts/decisions.ts from the records in this folder: run npm run decisions. -->

# Decisions

Each record states a decision and its reason, and links its issue or pull request. It follows the
minimal template of [MADR](https://adr.github.io/madr/).

A record's status says how far it binds:

${statuses.join("\n")}

A change to an accepted decision is a new record that supersedes or amends the old one.
[0001](0001-record-decisions.md) has the rules and the format. \`npm run decisions\` checks the
records and writes this list from their front matter.

| Number | Decision | Status | Date |
| --- | --- | --- | --- |
${rows.join("\n")}
`;
}

/** The Markdown files of docs/decisions/ as file name to text. */
export function readRecords(): Record<string, string> {
  const files: Record<string, string> = {};
  for (const name of readdirSync(DIRECTORY)) {
    if (name.endsWith(".md")) files[name] = readFileSync(new URL(name, DIRECTORY), "utf8");
  }
  return files;
}

// Run as a script (npm run decisions), not when the test imports it; see scripts/doc-images.ts.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const records = parseRecords(readRecords());
  const problems = checkRecords(records);
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  writeFileSync(new URL("index.md", DIRECTORY), indexText(records));
  console.log(`docs/decisions/index.md: ${String(records.length)} records`);
}
