// The results of the capacity measurement (scripts/capacity.ts) and their summary: a Markdown table
// with the median and range of each scenario over its runs, for the job summary of capacity.yml.

/** What one request saw. */
export interface Seen {
  status: number;
  firstByteMs: number;
  totalMs: number;
  bytes: number;
  retryAfter: string | null;
  code?: string;
}

/** What one scenario of one run measured. */
export interface Measured {
  scenario: string;
  slots: unknown;
  slotsFrom: unknown;
  /** The memory after the server started and rendered one small request. */
  baseMib: number;
  peakMib: number;
  oomKills: number;
  throttledMs: number;
  /** The longest GET /healthz took while the scenario ran, asked every 100 ms. */
  healthMs: number;
  /** The health requests that got no answer, such as those to a container that was killed. */
  healthFailed: number;
  requests: Seen[];
  ms: number;
}

/** The median and range of `values`, as text. */
function spread(values: number[]): string {
  const sorted = [...values].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  return `${String(median)} (${String(sorted[0])} to ${String(sorted.at(-1))})`;
}

/** The health requests of `runs` that got no answer, as text after their times, or nothing. */
function failures(runs: Measured[]): string {
  const failed = runs.reduce((sum, run) => sum + run.healthFailed, 0);
  return failed > 0 ? `, ${String(failed)} unanswered` : "";
}

/** One summary line of a scenario over its runs. */
function summaryLine(scenario: string, runs: Measured[]): string {
  const all = runs.flatMap((run) => run.requests);
  const statuses = Object.entries(Object.groupBy(all, (seen) => String(seen.status))).map(
    ([status, seen]) => `${status}: ${String((seen?.length ?? 0) / runs.length)}`,
  );
  const ok = all.filter((seen) => seen.status === 200);
  const retry = [...new Set(all.map((seen) => seen.retryAfter).filter((value) => value !== null))];
  return [
    scenario,
    String(runs[0]?.slots),
    spread(runs.map((run) => run.baseMib)),
    spread(runs.map((run) => run.peakMib)),
    statuses.join(", "),
    ok.length > 0 ? spread(ok.map((seen) => seen.totalMs)) : "-",
    spread(runs.map((run) => run.ms)),
    retry.join(", ") || "-",
    spread(runs.map((run) => run.throttledMs)),
    spread(runs.map((run) => run.healthMs)) + failures(runs),
    String(runs.reduce((sum, run) => sum + run.oomKills, 0)),
    ok[0]?.bytes ? String(Math.round(ok[0].bytes / 1024)) : "-",
  ].join(" | ");
}

/** The summary of `results` as Markdown: a heading of `title`, and one line per scenario. */
export function summaryOf(title: string, scenarios: string[], results: Measured[]): string {
  return [
    `### ${title}`,
    "",
    "Median (range) over the runs. Requests per run by status; times of the requests answered 200, in ms. Health ms: the slowest answer to GET /healthz, asked every 100 ms, and the requests it left unanswered.",
    "",
    "| Scenario | Slots | Base MiB | Peak MiB | Statuses | Request ms | Scenario ms | Retry-After | Throttled ms | Health ms | OOM kills | PDF KiB |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...scenarios.map(
      (scenario) =>
        `| ${summaryLine(
          scenario,
          results.filter((run) => run.scenario === scenario),
        )} |`,
    ),
    "",
  ].join("\n");
}
