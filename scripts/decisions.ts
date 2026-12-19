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
// The front matter is read as one `key: value` per line, plain or in double quotes; a line in any
// other form is reported (QUOTE_WHEN says when a value needs quotes). It does not catch every value
// YAML reads as a number, such as 1.50.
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
  /** What the front matter holds that this script cannot read, one message each. */
  unreadable: string[];
  text: string;
}

/**
 * When a value needs double quotes, as the message for a plain value this script cannot read says:
 * YAML would read such a value differently. LINE and NOT_TEXT below are the same rule as patterns.
 */
export const QUOTE_WHEN =
  'Put a value in double quotes when it starts with something other than an ASCII letter or a digit, holds ": " or " #", ends with ":", or is true, false, yes, no, on, off or null in any letter case.';

/**
 * One front matter line: a key, then a value on the same line, plain or in double quotes. A plain
 * value is one QUOTE_WHEN leaves plain (NOT_TEXT holds its words and the ending ":"). A quoted
 * value holds no backslash or quote, which YAML escapes.
 */
const LINE = /^([a-z_]+): (?:"([^"\\]*)"|([A-Za-z0-9](?:(?!: | #).)*))$/;
const NOT_TEXT = /^(true|false|yes|no|on|off|null)$|:$/i;
/** A line with a key and a plain value, not a quoted or block one: the line QUOTE_WHEN helps. */
const PLAIN = /^[a-z_]+: (?!"|[>|]\s*$)/;

/** The front matter of a Markdown text as key/value strings, and the lines it cannot read. */
function frontMatter(text: string): Pick<DecisionRecord, "fields" | "unreadable"> {
  const fields: Record<string, string> = {};
  const unreadable: string[] = [];
  const block = FRONT_MATTER.exec(text)?.[1];
  for (const line of block?.split("\n") ?? []) {
    const match = LINE.exec(line.trimEnd());
    const key = match?.[1];
    if (key === undefined || NOT_TEXT.test(match?.[3] ?? "")) {
      unreadable.push(
        `the front matter line "${line}" is not key: value on one line, as plain text or in double quotes without \\ or ".${PLAIN.test(line) ? ` ${QUOTE_WHEN}` : ""}`,
      );
    } else if (Object.hasOwn(fields, key)) {
      unreadable.push(`the front matter sets ${key} twice`);
    } else {
      fields[key] = match?.[2] ?? match?.[3] ?? "";
    }
  }
  return { fields, unreadable };
}

/** The records of a folder (file name to text), sorted by file name. The index is left out. */
export function parseRecords(files: Record<string, string>): DecisionRecord[] {
  return Object.entries(files)
    .filter(([file]) => file !== "index.md")
    .map(([file, raw]) => {
      const text = raw.replace(/\r\n/g, "\n");
      return { file, number: FILE.exec(file)?.[1] ?? "", ...frontMatter(text), text };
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

/** Whether a record links a file of this folder as [text](file), also as ./file or with a #fragment. */
const links = (record: DecisionRecord, file: string) =>
  new RegExp(`\\]\\((\\./)?${literal(file)}(#[^)]*)?\\)`).test(record.text);

/** The problems of one record on its own: its name, front matter, heading and source link. */
function checkRecord(record: DecisionRecord): string[] {
  const { file } = record;
  if (!record.number) return [`${file}: name it NNNN-<slug>.md, lowercase`];
  const problems = [
    ...record.unreadable,
    ...REQUIRED.filter((key) => !field(record, key)).map((key) => `the front matter has no ${key}`),
  ].map((problem) => `${file}: ${problem}`);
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
  if (field(record, "title") && heading !== wanted) {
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
  const next = successor === file ? undefined : byFile.get(successor);
  if (!next) {
    return [
      `${file}: superseded, but superseded_by ("${successor}") is not the file name of another record here, such as 0003-a-new-decision.md`,
    ];
  }
  const problems: string[] = [];
  if (!links(record, next.file)) {
    problems.push(`${file}: superseded by ${next.file}, but has no link [text](${next.file})`);
  }
  if (!links(next, file)) {
    problems.push(`${next.file}: supersedes ${file}, but has no link [text](${file})`);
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
  try {
    writeFileSync(new URL("index.md", DIRECTORY), indexText(readIndex(), records));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
  console.log(`docs/decisions/index.md: ${String(records.length)} records`);
}
