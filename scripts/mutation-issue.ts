// The issue of the weekly mutation run on main (.github/workflows/mutation.yml, job "issue"). Each
// part of src/ leaves its StrykerJS report in a folder of its own; this script reads them all,
// lists the mutants the tests missed, marks those the previous run did not have, and writes the
// issue's body and the list the next run compares with. It prints two numbers: the new mutants, and the
// parts that left a report.
//
//   node scripts/mutation-issue.ts <reports> <previous.json> <run-url> <body.md> <missed.json>
//
// <reports> holds a folder per part, named after it, with mutation.json, or incremental.json when
// the time limit stopped the part. <previous.json> is the previous run's <missed.json>; a file that
// does not exist means there is no previous run, and every missed mutant is new. A mutant is
// compared by its file, mutator, replacement and status, not by its line: an edit above it moves
// the line, not the mutant. Two equal mutants in one file count as two.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Missed, type Report, missedEntry, missedIn, score } from "./mutation.ts";

/** The new mutants the issue lists at most; the run's reports have them all. */
const LISTED = 150;

/** One part of src/ as the run left it. */
export interface Part {
  name: string;
  report: Report;
  /** The time limit stopped it: the report holds the mutants tested by then. */
  stopped: boolean;
}

/** How a missed mutant is compared with the previous run's. */
export const missedKey = ({ file, mutatorName, replacement, status }: Missed) =>
  [file, mutatorName, replacement ?? "", status].join("\t");

/** The mutants of `current` that `previous` does not have, each key counted as often as it occurs. */
export function newMissed(current: readonly Missed[], previous: readonly string[]): Missed[] {
  const left = new Map<string, number>();
  for (const key of previous) left.set(key, (left.get(key) ?? 0) + 1);
  return current.filter((mutant) => {
    const key = missedKey(mutant);
    const count = left.get(key) ?? 0;
    if (count > 0) left.set(key, count - 1);
    return count === 0;
  });
}

/** Every part's score row, missed mutants and unreached files. */
function readParts(parts: readonly Part[]) {
  const rows = parts.map(({ name, report, stopped }) => {
    const statuses = Object.values(report.files).flatMap((f) => f.mutants.map((m) => m.status));
    const count = (status: string) => statuses.filter((each) => each === status).length;
    const counts = ["Killed", "Timeout", "Survived", "NoCoverage"].map(count).join(" | ");
    return `| ${name}${stopped ? " (stopped)" : ""} | ${score(statuses)} | ${counts} |`;
  });
  const found = parts.map(({ report, stopped }) => missedIn(report, stopped));
  return {
    rows,
    missed: found.flatMap((part) => part.missed),
    notReached: found.flatMap((part) => part.notReached),
  };
}

/** The issue's body. `previous` is undefined when there is no previous run to compare with. */
export function issueBody(
  parts: readonly Part[],
  previous: readonly string[] | undefined,
  run: string,
) {
  const { rows, missed, notReached } = readParts(parts);
  const fresh = previous === undefined ? missed : newMissed(missed, previous);
  const rest = fresh.length - LISTED;
  const stopped = parts.some((part) => part.stopped);
  return {
    missed,
    fresh,
    body: [
      "Mutation testing on main, all of `src/`: the mutants the tests missed. A real gap becomes a test; noise is noted here. [`stryker.config.js`](https://github.com/eizedev/pagestone/blob/main/stryker.config.js) says how to tell them apart.",
      "",
      `Run: ${run}. The reports of every part are its artifacts.`,
      "",
      "| Part | Score | Killed | Timeout | Survived | No coverage |",
      "| --- | --- | --- | --- | --- | --- |",
      ...rows,
      "",
      ...(stopped
        ? [
            "A stopped part reached its time limit: it counts only the mutants tested by then. Mutants past that point can turn up as new in a later run that gets further.",
            "",
          ]
        : []),
      ...(notReached.length > 0
        ? [
            `No test reached these files in its own thread, so their mutants were not tested: ${notReached.map((file) => `\`${file}\``).join(", ")}.`,
            "",
          ]
        : []),
      previous === undefined
        ? `## Missed mutants: ${String(fresh.length)} (no previous run to compare with)`
        : `## New since the previous run: ${String(fresh.length)} of ${String(missed.length)} missed`,
      "",
      ...fresh.slice(0, LISTED).map(missedEntry),
      ...(rest > 0 ? [`- and ${String(rest)} more in the run's reports`] : []),
      "",
    ].join("\n"),
  };
}

/** The parts in a folder of reports, one folder each, in the order of their names. */
export function loadParts(folder: string): Part[] {
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .flatMap((name) => {
      const full = join(folder, name, "mutation.json");
      const partial = join(folder, name, "incremental.json");
      const file = existsSync(full) ? full : existsSync(partial) ? partial : undefined;
      if (file === undefined) return [];
      const report = JSON.parse(readFileSync(file, "utf8")) as Report;
      return [{ name, report, stopped: file === partial }];
    });
}

// Run as a script, not when the test imports it (scripts/doc-images.ts says why not import.meta.main).
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [reports, previousFile, run, bodyFile, missedFile] = process.argv.slice(2);
  if (!reports || !previousFile || !run || !bodyFile || !missedFile) {
    throw new Error(
      "usage: mutation-issue.ts <reports> <previous.json> <run-url> <body.md> <missed.json>",
    );
  }
  const previous = existsSync(previousFile)
    ? (JSON.parse(readFileSync(previousFile, "utf8")) as string[])
    : undefined;
  const parts = loadParts(reports);
  const { body, missed, fresh } = issueBody(parts, previous, run);
  writeFileSync(bodyFile, body);
  writeFileSync(missedFile, `${JSON.stringify(missed.map(missedKey).sort(), null, 2)}\n`);
  // the workflow comments on the issue only when there is something new, and keeps the previous
  // list when a part left no report
  console.log(`${String(fresh.length)} ${String(parts.length)}`);
}
