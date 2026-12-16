// The index of the decision records and the rules every record passes. Run `npm run decisions`
// after adding a record or changing its front matter: it checks the records and writes the table of
// docs/decisions/index.md from their front matter, between two marker comments. The prose around
// the table is written by hand. test/repository/decisions.test.ts fails when a record breaks a rule
// below or when the committed table differs from what this script writes.
//
// From record 0001: the front matter holds title, description, status and date, and superseded_by
// once another record replaces it; the status is one of 0001's; a record links its issue or pull
// request; a superseded record and its successor link each other; and four-digit numbers, each used
// once. This script's own conventions, so every record reads the same (CONTRIBUTING.md, "Record a
// decision"): the file name is NNNN-<lowercase-slug>.md, the date is YYYY-MM-DD, the heading is
// "# NNNN <title>", and superseded_by is the successor's file name.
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

/** The statuses of record 0001, which says what each means. */
const STATUSES: readonly string[] = ["accepted", "proposed", "superseded"];

/** The comments around the written table in index.md. */
export const START =
  "<!-- The table below is written by npm run decisions. Do not edit it by hand. -->";
export const END = "<!-- End of the written table. -->";

/** A text as a regular expression that matches it literally. */
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A link to an issue or pull request of this repository. */
const SOURCE = new RegExp(`${literal(REPOSITORY)}/(issues|pull)/\\d+`);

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
    .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

/** A field of the front matter, or "" when it is missing. */
const field = (record: DecisionRecord, key: string) =>
  Object.hasOwn(record.fields, key) ? (record.fields[key] ?? "") : "";

/** A real day written as YYYY-MM-DD. */
function isDate(text: string): boolean {
  const day = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === text;
}

/** Whether a record links a file of this folder, also as ./file or with a #fragment. */
const links = (record: DecisionRecord, file: string) =>
  new RegExp(`\\]\\((\\./)?${literal(file)}(#[^)]*)?\\)`).test(record.text);

/** The problems of one record on its own: its name, front matter, heading and source link. */
function checkRecord(record: DecisionRecord): string[] {
  const { file } = record;
  if (!record.number) return [`${file}: name it NNNN-<slug>.md, lowercase`];
  const problems = REQUIRED.filter((key) => !field(record, key)).map(
    (key) => `${file}: the front matter has no ${key}`,
  );
  const status = field(record, "status");
  if (status && !STATUSES.includes(status)) {
    problems.push(`${file}: status "${status}" is none of ${STATUSES.join(", ")}`);
  }
  const date = field(record, "date");
  if (date && !isDate(date)) {
    problems.push(`${file}: date "${date}" is not a day as YYYY-MM-DD`);
  }
  const heading = /^# (.+)$/m.exec(record.text.replace(FRONT_MATTER, ""))?.[1] ?? "";
  const wanted = `${record.number} ${field(record, "title")}`;
  if (heading !== wanted) {
    problems.push(`${file}: the heading is "${heading}", expected "# ${wanted}"`);
  }
  if (!SOURCE.test(record.text)) {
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
  if (!next) {
    return [
      `${file}: superseded, but superseded_by ("${successor}") is not the file name of a record here, such as 0003-a-new-decision.md`,
    ];
  }
  const problems: string[] = [];
  if (!links(record, next.file)) {
    problems.push(`${file}: superseded by ${next.file}, but does not link it`);
  }
  if (!links(next, file)) {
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

/**
 * The index with its table written from the records. Only the text between the marker comments
 * changes; a page without them is an error, since the script would not know where the table goes.
 */
export function indexText(index: string, records: DecisionRecord[]): string {
  const start = index.indexOf(START);
  const end = index.indexOf(END);
  if (start < 0 || end < start) {
    throw new Error(
      `docs/decisions/index.md: the table needs the comments "${START}" and "${END}"`,
    );
  }
  const rows = records.map(
    (r) =>
      `| [${r.number}](${r.file}) | ${field(r, "title").replace(/([\\|[\]])/g, "\\$1")} | ${field(r, "status")} | ${field(r, "date")} |`,
  );
  const table = ["| Number | Decision | Status | Date |", "| --- | --- | --- | --- |", ...rows];
  return `${index.slice(0, start)}${START}\n\n${table.join("\n")}\n\n${index.slice(end)}`;
}

/** The committed index. */
export const readIndex = () => readFileSync(new URL("index.md", DIRECTORY), "utf8");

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
  writeFileSync(new URL("index.md", DIRECTORY), indexText(readIndex(), records));
  console.log(`docs/decisions/index.md: ${String(records.length)} records`);
}
