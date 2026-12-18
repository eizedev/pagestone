// Measures what the REST server in its container image can carry (#33, #277, #299, #181): the
// memory with nothing to do, one render at the print budget's defaults, ten requests at once,
// synchronous and as jobs, charts at the limit of one chart, and pictures at and past the image
// budgets, in a container limited by cgroups. The workflow capacity.yml runs it on GitHub's runners
// at 1 CPU / 1 GiB and at 2 CPUs / 2 GiB; docs/reference/operations.md#capacity has the results and
// the defaults taken from them. Each scenario runs in a fresh container, so its memory peak is its
// own; each runs `--runs` times, and the summary gives the median and the range.
//
//   docker build --file docker/Dockerfile --tag pagestone .
//   node scripts/capacity.ts --image pagestone --cpus 1 --memory 1g --runs 3 --out capacity
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { PRINT_BUDGET } from "../src/engine/budget.ts";
import { CHART_LIMITS } from "../src/engine/charts/limits.ts";
import { bytesRequest, pixelsRequest } from "./capacity-images.ts";
import { budgetRequest, chartRequest } from "./capacity-request.ts";

const { values: options } = parseArgs({
  options: {
    image: { type: "string", default: "pagestone" },
    cpus: { type: "string", default: "1" },
    memory: { type: "string", default: "1g" },
    runs: { type: "string", default: "3" },
    out: { type: "string", default: "capacity" },
  },
});

const MIB = 1024 * 1024;
const AT_ONCE = 10;
const BUDGET = JSON.stringify(budgetRequest());
/** The report five times over: 100,000 printed cells, for a print budget raised to fit it. */
const FIVEFOLD = JSON.stringify(budgetRequest(5));
/** One heatmap at the limit of one chart, and the most charts a report draws, each at it. */
const CHART = JSON.stringify(chartRequest());
const CHARTS = JSON.stringify(chartRequest(PRINT_BUDGET.charts));
/**
 * Pictures of 25 million pixels each, the limit of one image: one, two (the pixel budget's default
 * of 50 million) and four. Pictures of noise of about 2 MiB each: 8 MiB, 16 MiB (the byte budget's
 * default) and 32 MiB (#181). Those past a default go as jobs, which may run past the time limit of
 * a synchronous render.
 */
const PIXELS_25M = JSON.stringify(pixelsRequest(1));
const PIXELS_50M = JSON.stringify(pixelsRequest(2));
const PIXELS_100M = JSON.stringify(pixelsRequest(4));
const BYTES_8M = JSON.stringify(bytesRequest(4));
const BYTES_16M = JSON.stringify(bytesRequest(8));
const BYTES_32M = JSON.stringify(bytesRequest(16));
const INVOICE = readFileSync(new URL("../examples/invoice.json", import.meta.url), "utf8");

/** What one request saw. */
interface Seen {
  status: number;
  firstByteMs: number;
  totalMs: number;
  bytes: number;
  retryAfter: string | null;
  code?: string;
}

/** What one scenario of one run measured. */
interface Measured {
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

const docker = (...args: string[]) =>
  execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** Starts the server's container with the cgroup limits and the Compose file's hardening. */
function startContainer(env: readonly string[]): { id: string; url: string } {
  const id = docker(
    ...["run", "--detach", "--cpus", options.cpus, "--memory", options.memory],
    ...["--memory-swap", options.memory, "--pids-limit", "512", "--read-only"],
    ...["--tmpfs", "/tmp:size=512m,mode=1777", "--cap-drop", "ALL"],
    ...["--security-opt", "no-new-privileges:true"],
    ...["--security-opt", "seccomp=docker/seccomp.json"],
    ...["--env", "PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED=true"],
    ...env.flatMap((setting) => ["--env", setting]),
    ...["--publish", "127.0.0.1::8080", options.image],
  );
  const port = docker("port", id, "8080/tcp").split("\n")[0]?.split(":").at(-1) ?? "";
  return { id, url: `http://127.0.0.1:${port}` };
}

async function untilReady(url: string): Promise<void> {
  for (let tries = 0; tries < 240; tries += 1) {
    const ready = await fetch(`${url}/readyz`).then(
      (r) => r.ok,
      () => false,
    );
    if (ready) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("the server did not become ready");
}

/** A file of the container's cgroup, read inside it, where the container sees its own. */
const cgroup = (id: string, file: string) => docker("exec", id, "cat", `/sys/fs/cgroup/${file}`);

/** The value of `key` in a cgroup file of `key value` lines. */
function field(text: string, key: string): number {
  const line = text.split("\n").find((entry) => entry.startsWith(`${key} `));
  return Number(line?.split(" ")[1] ?? 0);
}

/** Sends `body` to `path` and notes what came back and when. */
async function send(url: string, path: string, body: string): Promise<Seen> {
  const begun = performance.now();
  const response = await fetch(`${url}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
  const firstByteMs = performance.now() - begun;
  const bytes = (await response.arrayBuffer()).byteLength;
  const seen: Seen = {
    status: response.status,
    firstByteMs: Math.round(firstByteMs),
    totalMs: Math.round(performance.now() - begun),
    bytes,
    retryAfter: response.headers.get("retry-after"),
  };
  return seen;
}

/** Sends a job, then asks for its status until it finished; the time is to its end. */
async function job(url: string, body = BUDGET): Promise<Seen> {
  const begun = performance.now();
  const created = await fetch(`${url}/v1/jobs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
  const answer = (await created.json()) as { id?: string; code?: string };
  const seen = (status: number, code?: string): Seen => ({
    status,
    firstByteMs: 0,
    totalMs: Math.round(performance.now() - begun),
    bytes: 0,
    retryAfter: created.headers.get("retry-after"),
    ...(code === undefined ? {} : { code }),
  });
  if (created.status !== 202 || answer.id === undefined) return seen(created.status, answer.code);
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const status = (await (await fetch(`${url}/v1/jobs/${answer.id}`)).json()) as {
      state: string;
    };
    if (["succeeded", "failed", "cancelled"].includes(status.state)) {
      return seen(status.state === "succeeded" ? 200 : 500, status.state);
    }
  }
}

/** A scenario: the settings of its server, and its requests, sent at once. */
interface Scenario {
  readonly env: readonly string[];
  readonly send: (url: string) => Promise<Seen>[];
}

/**
 * Every request of the measurement comes from one address. Ten callers, as ten people would send
 * them, are measured with a share per caller as large as the wait list: the turns change the order,
 * not how many are served.
 */
const TEN_CALLERS = ["PAGESTONE_LIMITS_CONCURRENCY_WAIT_PER_CALLER=4"];

const ten = (request: () => Promise<Seen>) => Array.from({ length: AT_ONCE }, request);

const SCENARIOS: Record<string, Scenario> = {
  one: { env: [], send: (url) => [send(url, "/v1/render", BUDGET)] },
  "ten-sync": { env: TEN_CALLERS, send: (url) => ten(() => send(url, "/v1/render", BUDGET)) },
  "ten-sync-one-caller": { env: [], send: (url) => ten(() => send(url, "/v1/render", BUDGET)) },
  "ten-small": { env: TEN_CALLERS, send: (url) => ten(() => send(url, "/v1/render", INVOICE)) },
  "ten-jobs": { env: [], send: (url) => ten(() => job(url)) },
  "job-fivefold": {
    env: [
      "PAGESTONE_LIMITS_BUDGET_PRINTED_CELLS=100000",
      "PAGESTONE_LIMITS_BUDGET_TOTAL_TEXT_ELEMENTS=100000",
      "PAGESTONE_LIMITS_BUDGET_TOTAL_TEXT_BYTES=10485760",
      "PAGESTONE_LIMITS_BUDGET_PAGES=500",
    ],
    send: (url) => [job(url, FIVEFOLD)],
  },
  "one-chart": { env: [], send: (url) => [send(url, "/v1/render", CHART)] },
  "charts-raised": {
    env: [
      `PAGESTONE_LIMITS_BUDGET_CHART_VALUES=${String(PRINT_BUDGET.charts * CHART_LIMITS.values)}`,
    ],
    send: (url) => [job(url, CHARTS)],
  },
  "pixels-25m": { env: [], send: (url) => [send(url, "/v1/render", PIXELS_25M)] },
  "pixels-50m": { env: [], send: (url) => [send(url, "/v1/render", PIXELS_50M)] },
  "pixels-100m": {
    env: ["PAGESTONE_LIMITS_BUDGET_TOTAL_IMAGE_PIXELS=100000000"],
    send: (url) => [job(url, PIXELS_100M)],
  },
  "bytes-8m": { env: [], send: (url) => [send(url, "/v1/render", BYTES_8M)] },
  "bytes-16m": { env: [], send: (url) => [send(url, "/v1/render", BYTES_16M)] },
  "bytes-32m": {
    env: ["PAGESTONE_LIMITS_BUDGET_TOTAL_IMAGE_BYTES=33554432"],
    send: (url) => [job(url, BYTES_32M)],
  },
};

/** The server's `started` line, from the container's standard error. */
function startedLine(id: string): Record<string, unknown> {
  const { stderr } = spawnSync("docker", ["logs", id], { encoding: "utf8" });
  for (const line of stderr.split("\n")) {
    try {
      const fields = JSON.parse(line) as Record<string, unknown>;
      if (fields.msg === "started") return fields;
    } catch {
      // a line that is no JSON, such as one of Chromium's own
    }
  }
  return {};
}

/**
 * Asks GET /healthz every 100 ms until `done` settles: the health check of the image must keep
 * answering while a render holds the server's thread. Gives the longest answer in ms, and how many
 * requests got none; a request waits at most 30 s.
 */
async function slowestHealth(
  url: string,
  done: Promise<unknown>,
): Promise<{ healthMs: number; healthFailed: number }> {
  const state = { finished: false };
  void done.finally(() => (state.finished = true));
  let slowest = 0;
  let failed = 0;
  while (!state.finished) {
    const begun = performance.now();
    const answered = await fetch(`${url}/healthz`, { signal: AbortSignal.timeout(30_000) })
      .then((response) => response.arrayBuffer())
      .then(
        () => true,
        () => false,
      );
    if (answered) slowest = Math.max(slowest, performance.now() - begun);
    else failed += 1;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return { healthMs: Math.round(slowest), healthFailed: failed };
}

/** Runs one scenario in a fresh container, after one small render to warm it up. */
async function measure(scenario: string): Promise<Measured> {
  const { env, send: requests } = SCENARIOS[scenario] ?? { env: [], send: () => [] };
  const { id, url } = startContainer(env);
  try {
    await untilReady(url);
    await send(url, "/v1/render", INVOICE);
    const baseMib = Math.round(Number(cgroup(id, "memory.current")) / MIB);
    const begun = performance.now();
    // a request whose connection broke, such as one to a container that was killed, is status 0
    const all = Promise.all(
      requests(url).map((sent) =>
        sent.catch((error: unknown): Seen => ({
          status: 0,
          firstByteMs: 0,
          totalMs: 0,
          bytes: 0,
          retryAfter: null,
          code: error instanceof Error ? error.message : "failed",
        })),
      ),
    );
    const probe = slowestHealth(url, all);
    const seen = await all;
    const ms = Math.round(performance.now() - begun);
    const health = await probe;
    const started = startedLine(id);
    return {
      scenario,
      slots: started.slots,
      slotsFrom: started.slotsFrom,
      baseMib,
      peakMib: Math.round(Number(cgroup(id, "memory.peak")) / MIB),
      oomKills: field(cgroup(id, "memory.events"), "oom_kill"),
      throttledMs: Math.round(field(cgroup(id, "cpu.stat"), "throttled_usec") / 1000),
      ...health,
      requests: seen,
      ms,
    };
  } finally {
    docker("rm", "--force", id);
  }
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

const results: Measured[] = [];
mkdirSync(options.out, { recursive: true });
const name = `${options.cpus}cpu-${options.memory}`;
for (let run = 0; run < Number(options.runs); run += 1) {
  for (const scenario of Object.keys(SCENARIOS)) {
    results.push(await measure(scenario));
    // written after each scenario, so a run that breaks off keeps what it measured
    writeFileSync(join(options.out, `${name}.json`), JSON.stringify(results, null, 2));
  }
}
const summary = [
  `### ${options.cpus} CPU, ${options.memory} memory, ${options.runs} runs`,
  "",
  "Median (range) over the runs. Requests per run by status; times of the requests answered 200, in ms. Health ms: the slowest answer to GET /healthz, asked every 100 ms, and the requests it left unanswered.",
  "",
  "| Scenario | Slots | Base MiB | Peak MiB | Statuses | Request ms | Scenario ms | Retry-After | Throttled ms | Health ms | OOM kills | PDF KiB |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ...Object.keys(SCENARIOS).map(
    (scenario) =>
      `| ${summaryLine(
        scenario,
        results.filter((run) => run.scenario === scenario),
      )} |`,
  ),
  "",
].join("\n");
writeFileSync(join(options.out, `${name}.md`), summary);
if (process.env.GITHUB_STEP_SUMMARY !== undefined)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
process.stdout.write(summary);
