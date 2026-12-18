// Mutation testing on files of src/, report-only: `npm run mutation -- <file>...` runs StrykerJS
// with stryker.config.js on the files given; .github/workflows/mutation.yml runs it on each part of
// src/ every week, and on a pull request's changed files when someone asks with the label
// "mutation". A mutant is a small change to the code, such as `<` for `<=`; a mutant the tests miss
// ("survived") marks a test that stays green when the code is wrong.
//
// Files outside the config's `mutate` patterns are left out, so its exclusions hold here too. With
// no file left it says so and exits 0. Inside GitHub Actions it writes the score and the mutants
// that survived into the job summary (GITHUB_STEP_SUMMARY); the HTML report is in
// reports/mutation/.
//
// MUTATION_MINUTES, when set, limits the run: StrykerJS is stopped then, and the summary counts the
// mutants it tested until that point, from the incremental report it saves when it is stopped. The
// exit code is StrykerJS's, 0 unless the run itself failed, and 0 when the time limit stopped it.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, matchesGlob, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const REPORT = join(root, "reports/mutation/mutation.json");
/**
 * StrykerJS's incremental report: written after every run, and when the time limit stops it, with
 * the mutants tested so far.
 */
const INCREMENTAL = "reports/mutation/incremental.json";

/** How the time limit stopped a run: after how many minutes, and the files the run was given. */
export interface Stopped {
  minutes: number;
  given: readonly string[];
}

/** The mutants listed in the job summary at most; the HTML report has them all. */
const LISTED = 100;

/** The `mutate` patterns of stryker.config.js: JavaScript, as StrykerJS reads it, so imported here. */
export async function readMutate(): Promise<string[]> {
  const url = new URL("../stryker.config.js", import.meta.url).href;
  const { default: config } = (await import(url)) as { default: { mutate: string[] } };
  return config.mutate;
}

/** The files of `files` that the `mutate` patterns take: a `!` pattern leaves a file out. */
export function selectFiles(files: readonly string[], mutate: readonly string[]): string[] {
  const include = mutate.filter((pattern) => !pattern.startsWith("!"));
  const exclude = mutate.filter((pattern) => pattern.startsWith("!")).map((p) => p.slice(1));
  return files.filter(
    (file) =>
      include.some((pattern) => matchesGlob(file, pattern)) &&
      !exclude.some((pattern) => matchesGlob(file, pattern)),
  );
}

/** The part of StrykerJS's JSON report (mutation-testing-report-schema) the summary reads. */
export interface Report {
  files: Record<
    string,
    {
      mutants: {
        mutatorName: string;
        replacement?: string;
        status: string;
        location: { start: { line: number; column: number } };
      }[];
    }
  >;
}

/** Statuses that count for the score; CompileError, RuntimeError and Ignored do not. */
const DETECTED = new Set(["Killed", "Timeout"]);
const UNDETECTED = new Set(["Survived", "NoCoverage"]);

/** The mutation score as StrykerJS counts it: detected mutants of all valid ones, in per cent. */
export function score(statuses: readonly string[]): string {
  const detected = statuses.filter((status) => DETECTED.has(status)).length;
  const valid = detected + statuses.filter((status) => UNDETECTED.has(status)).length;
  return valid === 0 ? "n/a" : `${((100 * detected) / valid).toFixed(1)} %`;
}

/**
 * One line of code as a Markdown code span: on one line, cut to a readable length, between more
 * backticks than any run of them inside, as CommonMark asks, so an empty template literal shows too.
 */
export function code(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  const shown = line.length > 80 ? `${line.slice(0, 79)}…` : line;
  const longest = Math.max(0, ...(shown.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence} ${shown} ${fence}`;
}

type Mutant = Report["files"][string]["mutants"][number];

/** A mutant the tests missed, with its file. */
export interface Missed extends Mutant {
  file: string;
}

/** The mutants of one file the tests missed, in the order of the code. */
function missedMutants(file: string, mutants: readonly Mutant[]): Missed[] {
  return mutants
    .filter((mutant) => UNDETECTED.has(mutant.status))
    .sort((a, b) => a.location.start.line - b.location.start.line)
    .map((mutant) => ({ ...mutant, file }));
}

/** One missed mutant as a list entry: where, which mutator, and the code it put there. */
export function missedEntry({
  file,
  location: { start },
  mutatorName,
  replacement,
  status,
}: Missed) {
  const where = `${file}:${String(start.line)}:${String(start.column)}`;
  const what = status === "NoCoverage" ? "no test reached it" : "survived";
  return `- \`${where}\` ${mutatorName}, ${what}: ${code(replacement ?? "")}`;
}

/**
 * Whether no test reached any mutant of the file. Coverage is read in each test's own thread, so
 * this is what a file that runs only in a worker or a child process looks like (stryker.config.js).
 */
const unreached = (mutants: readonly Mutant[]) =>
  mutants.some((mutant) => mutant.status === "NoCoverage") &&
  mutants.every((mutant) => !DETECTED.has(mutant.status) && mutant.status !== "Survived");

/** What the summary says above the table of a run the time limit stopped. */
function stoppedNote({ minutes, given }: Stopped, report: Report): string[] {
  const left = given.filter((file) => !Object.hasOwn(report.files, file));
  return [
    `Stopped at the time limit of ${String(minutes)} minutes. Killed, Timeout and Survived count ` +
      "only the mutants tested by then; No coverage counts them all, as StrykerJS finds those " +
      "before the first test. Run `npm run mutation -- <file>` locally for the rest.",
    "",
    ...(left.length > 0
      ? [
          `Not in the report (not reached, or without mutants): ${left.map((file) => `\`${file}\``).join(", ")}.`,
          "",
        ]
      : []),
  ];
}

/**
 * The mutants a report's tests missed, sorted by file and line, and the files no test reached in
 * its own thread, which are named once rather than listed mutant by mutant. In a run the time limit
 * stopped, a file with no mutant tested yet looks unreached, so none is.
 */
export function missedIn(report: Report, stopped: boolean) {
  const files = Object.entries(report.files).sort(([a], [b]) => (a < b ? -1 : 1));
  const notReached = stopped
    ? []
    : files.filter(([, { mutants }]) => unreached(mutants)).map(([file]) => file);
  const missed = files
    .filter(([file]) => !notReached.includes(file))
    .flatMap(([file, { mutants }]) => missedMutants(file, mutants));
  return { notReached, missed };
}

/**
 * The job summary: the score per file, then the mutants the tests missed. `stopped` says how the
 * time limit stopped the run, so the report holds only the mutants tested by then.
 */
export function summary(report: Report, stopped?: Stopped): string {
  // a stopped run leaves no HTML report, only the incremental one in JSON
  const reportKind = stopped === undefined ? "HTML" : "JSON (incremental.json)";
  const files = Object.entries(report.files).sort(([a], [b]) => (a < b ? -1 : 1));
  const rows = files.map(([file, { mutants }]) => {
    const statuses = mutants.map((mutant) => mutant.status);
    const counts = ["Killed", "Timeout", "Survived", "NoCoverage"].map(
      (status) => statuses.filter((each) => each === status).length,
    );
    return `| \`${file}\` | ${score(statuses)} | ${counts.join(" | ")} |`;
  });
  const { notReached, missed } = missedIn(report, stopped !== undefined);
  const rest = missed.length - LISTED;
  return [
    "## Mutation testing (report-only)",
    "",
    ...(stopped ? stoppedNote(stopped, report) : []),
    "| File | Score | Killed | Timeout | Survived | No coverage |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
    ...notReached.map(
      (file) =>
        `No test reached \`${file}\` in its own thread. Code that runs only in a worker or a ` +
        "child process, such as the template worker, looks like this: its mutants were not tested.\n",
    ),
    missed.length > 0
      ? "Mutants the tests missed:"
      : `No ${notReached.length > 0 ? "other " : ""}mutant survived.`,
    "",
    ...missed.slice(0, LISTED).map(missedEntry),
    ...(rest > 0 ? [`- and ${String(rest)} more in the ${reportKind} report`] : []),
    "",
    `The ${reportKind} report is in the artifact \`mutation-report-<part>\` of the run. stryker.config.js says how to read it.`,
    "",
  ].join("\n");
}

// Run as a script (npm run mutation), not when the test imports it; see scripts/doc-images.ts.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // paths as the patterns write them: from the repository root, with forward slashes; npm runs
  // the script in the root and leaves the folder it was called from in INIT_CWD
  const from = process.env.INIT_CWD ?? process.cwd();
  const given = process.argv
    .slice(2)
    .map((arg) => relative(root, resolve(from, arg)).split(sep).join("/"));
  const files = selectFiles(given, await readMutate());
  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (files.length === 0) {
    const message =
      "No file to mutate: give files of src/ that stryker.config.js's `mutate` takes.";
    console.log(message);
    if (summaryFile) appendFileSync(summaryFile, `${message}\n`);
  } else {
    const core = createRequire(import.meta.url).resolve("@stryker-mutator/core/package.json");
    const stryker = join(dirname(core), "bin/stryker.js");
    const minutes = Number(process.env.MUTATION_MINUTES ?? "0");
    // a partial report of an earlier run would let incremental mode reuse its results
    rmSync(join(root, INCREMENTAL), { force: true });
    const args = [
      "run",
      "--mutate",
      files.join(","),
      "--incremental",
      "--incrementalFile",
      INCREMENTAL,
    ];
    // on SIGINT, StrykerJS saves the incremental report before it exits; a hang in its clean-up is
    // left to the workflow step's own time limit
    const limit = minutes > 0 ? { timeout: minutes * 60_000, killSignal: "SIGINT" as const } : {};
    const run = spawnSync(process.execPath, [stryker, ...args], {
      cwd: root,
      stdio: "inherit",
      ...limit,
    });
    // StrykerJS exits with a code of its own then, so the timeout tells that the limit stopped it
    const timedOut = (run.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
    const read = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Report;
    let text = "";
    if (run.status === 0) text = summary(read(REPORT));
    else if (timedOut && existsSync(join(root, INCREMENTAL))) {
      text = summary(read(join(root, INCREMENTAL)), { minutes, given: files });
    } else if (timedOut) {
      text = `Stopped at the time limit of ${String(minutes)} minutes before a mutant was tested.\n`;
    }
    if (summaryFile && text) appendFileSync(summaryFile, text);
    process.exitCode = timedOut ? 0 : (run.status ?? 1);
  }
}
