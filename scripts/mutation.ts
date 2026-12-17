// Mutation testing on files of src/, report-only: `npm run mutation -- <file>...` runs StrykerJS
// with stryker.config.js on the files given, and .github/workflows/mutation.yml on the files a pull
// request changes. A mutant is a small change to the code, such as `<` for `<=`; a mutant the
// tests miss ("survived") marks a test that stays green when the code is wrong.
//
// Files outside the config's `mutate` patterns are left out, so its exclusions hold here too. With
// no file left it says so and exits 0. Inside GitHub Actions it writes the score and the mutants
// that survived into the job summary (GITHUB_STEP_SUMMARY); the HTML report is in
// reports/mutation/.
//
// MUTATION_MINUTES, when set, limits the run: StrykerJS is stopped then, and the summary counts the
// mutants it tested until that point, from the partial report it saves when it is stopped. The
// exit code is StrykerJS's, 0 unless the run itself failed, and 0 when the time limit stopped it.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, matchesGlob, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const REPORT = join(root, "reports/mutation/mutation.json");
/** The report StrykerJS saves of the mutants tested so far when it is stopped (incremental mode). */
const PARTIAL = "reports/mutation/partial.json";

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
function score(statuses: readonly string[]): string {
  const detected = statuses.filter((status) => DETECTED.has(status)).length;
  const valid = detected + statuses.filter((status) => UNDETECTED.has(status)).length;
  return valid === 0 ? "n/a" : `${((100 * detected) / valid).toFixed(1)} %`;
}

/**
 * One line of code as a Markdown code span: on one line, cut to a readable length, between more
 * backticks than any run of them inside, as CommonMark asks, so an empty template literal shows too.
 */
function code(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  const shown = line.length > 80 ? `${line.slice(0, 79)}…` : line;
  const longest = Math.max(0, ...(shown.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence} ${shown} ${fence}`;
}

type Mutant = Report["files"][string]["mutants"][number];

/** The list entries of the mutants of one file the tests missed, in the order of the code. */
function missedMutants(file: string, mutants: readonly Mutant[]): string[] {
  return mutants
    .filter((mutant) => UNDETECTED.has(mutant.status))
    .sort((a, b) => a.location.start.line - b.location.start.line)
    .map(({ location: { start }, mutatorName, replacement, status }) => {
      const where = `${file}:${String(start.line)}:${String(start.column)}`;
      const what = status === "NoCoverage" ? "no test reached it" : "survived";
      return `- \`${where}\` ${mutatorName}, ${what}: ${code(replacement ?? "")}`;
    });
}

/**
 * Whether no test reached any mutant of the file. Coverage is read in each test's own thread, so
 * this is what a file that runs only in a worker or a child process looks like (stryker.config.js).
 */
const unreached = (mutants: readonly Mutant[]) =>
  mutants.some((mutant) => mutant.status === "NoCoverage") &&
  mutants.every((mutant) => !DETECTED.has(mutant.status) && mutant.status !== "Survived");

/**
 * The job summary: the score per file, then the mutants the tests missed. `stoppedAfter` is the
 * time limit in minutes when it stopped the run, so the report holds only the mutants tested by then.
 */
export function summary(report: Report, stoppedAfter?: number): string {
  // a stopped run leaves no HTML report, only the partial one in JSON
  const reportKind = stoppedAfter === undefined ? "HTML" : "partial JSON";
  const files = Object.entries(report.files).sort(([a], [b]) => (a < b ? -1 : 1));
  const rows = files.map(([file, { mutants }]) => {
    const statuses = mutants.map((mutant) => mutant.status);
    const counts = ["Killed", "Timeout", "Survived", "NoCoverage"].map(
      (status) => statuses.filter((each) => each === status).length,
    );
    return `| \`${file}\` | ${score(statuses)} | ${counts.join(" | ")} |`;
  });
  const notReached = files.filter(([, { mutants }]) => unreached(mutants)).map(([file]) => file);
  const missed = files
    .filter(([file]) => !notReached.includes(file))
    .flatMap(([file, { mutants }]) => missedMutants(file, mutants));
  const rest = missed.length - LISTED;
  return [
    "## Mutation testing (report-only)",
    "",
    ...(stoppedAfter === undefined
      ? []
      : [
          `Stopped at the time limit of ${String(stoppedAfter)} minutes: the table counts only the ` +
            "mutants tested by then, and a file it leaves out was not reached. Run " +
            "`npm run mutation -- <file>` locally for the rest.",
          "",
        ]),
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
    ...missed.slice(0, LISTED),
    ...(rest > 0 ? [`- and ${String(rest)} more in the ${reportKind} report`] : []),
    "",
    `The ${reportKind} report is in the artifact \`mutation-report\`. stryker.config.js says how to read it.`,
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
    rmSync(join(root, PARTIAL), { force: true });
    const args = [
      "run",
      "--mutate",
      files.join(","),
      "--incremental",
      "--incrementalFile",
      PARTIAL,
    ];
    // on SIGINT, StrykerJS saves the partial report before it exits
    const limit = minutes > 0 ? { timeout: minutes * 60_000, killSignal: "SIGINT" as const } : {};
    const run = spawnSync(process.execPath, [stryker, ...args], {
      cwd: root,
      stdio: "inherit",
      ...limit,
    });
    // StrykerJS exits with a code of its own then, so the timeout tells that the limit stopped it
    const timedOut = (run.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
    const stopped = timedOut && existsSync(join(root, PARTIAL));
    const read = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Report;
    if (summaryFile && run.status === 0) appendFileSync(summaryFile, summary(read(REPORT)));
    if (summaryFile && stopped) {
      appendFileSync(summaryFile, summary(read(join(root, PARTIAL)), minutes));
    }
    process.exitCode = stopped ? 0 : (run.status ?? 1);
  }
}
