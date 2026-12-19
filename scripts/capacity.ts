// Measures what the REST server in its container image can carry (#33, #277, #299, #181): the
// memory with nothing to do, one render at the print budget's defaults, ten requests at once,
// synchronous and as jobs, charts at the limit of one chart, and pictures at and past the image
// budgets, in a container limited by cgroups. The workflow capacity.yml runs it on GitHub's runners
// at 1 CPU / 1 GiB and at 2 CPUs / 2 GiB; docs/reference/operations.md#capacity has the results and
// the defaults taken from them. Each scenario runs in a fresh container, so its memory peak is its
// own; each runs `--runs` times, and the summary gives the median and the range. `--set ceilings`
// runs the scenarios of capacity-ceilings.ts instead, which grow each limit until it breaks (#237).
//
//   docker build --file docker/Dockerfile --tag pagestone .
//   node scripts/capacity.ts --image pagestone --cpus 1 --memory 1g --runs 3 --out capacity
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { PRINT_BUDGET } from "../src/engine/budget.ts";
import { CHART_LIMITS } from "../src/engine/charts/limits.ts";
import { CEILINGS } from "./capacity-ceilings.ts";
import { broken, job as sendJob, type Scenario, send } from "./capacity-http.ts";
import { bytesRequest, pixelsRequest } from "./capacity-images.ts";
import { buildRaisedImage, imageFor, isRaisedImage } from "./capacity-raised.ts";
import { budgetRequest, chartRequest } from "./capacity-request.ts";
import { type Measured, type Seen, summaryOf } from "./capacity-summary.ts";

const { values: options } = parseArgs({
  options: {
    image: { type: "string", default: "pagestone" },
    cpus: { type: "string", default: "1" },
    memory: { type: "string", default: "1g" },
    runs: { type: "string", default: "3" },
    out: { type: "string", default: "capacity" },
    // "defaults": the scenarios below; "ceilings": those of capacity-ceilings.ts (#237)
    set: { type: "string", default: "defaults" },
    // a comma-separated list of the set's scenarios to run instead of all of them
    only: { type: "string", default: "" },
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

const docker = (...args: string[]) =>
  execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** Starts the server's container with the cgroup limits and the Compose file's hardening. */
function startContainer(env: readonly string[], image: string): { id: string; url: string } {
  const id = docker(
    ...["run", "--detach", "--cpus", options.cpus, "--memory", options.memory],
    ...["--memory-swap", options.memory, "--pids-limit", "512", "--read-only"],
    ...["--tmpfs", "/tmp:size=512m,mode=1777", "--cap-drop", "ALL"],
    ...["--security-opt", "no-new-privileges:true"],
    ...["--security-opt", "seccomp=docker/seccomp.json"],
    ...["--env", "PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED=true"],
    ...env.flatMap((setting) => ["--env", setting]),
    ...["--publish", "127.0.0.1::8080", image],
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

/**
 * A file of the container's cgroup, read inside it, where the container sees its own; empty when
 * the container stopped, such as when the kernel ended the server itself.
 */
function cgroup(id: string, file: string): string {
  try {
    return docker("exec", id, "cat", `/sys/fs/cgroup/${file}`);
  } catch {
    return "";
  }
}

/** The value of `key` in a cgroup file of `key value` lines. */
function field(text: string, key: string): number {
  const line = text.split("\n").find((entry) => entry.startsWith(`${key} `));
  return Number(line?.split(" ")[1] ?? 0);
}

/**
 * Every request of the measurement comes from one address. Ten callers, as ten people would send
 * them, are measured with a share per caller as large as the wait list: the turns change the order,
 * not how many are served.
 */
const TEN_CALLERS = ["PAGESTONE_LIMITS_CONCURRENCY_WAIT_PER_CALLER=4"];

const ten = (request: () => Promise<Seen>) => Array.from({ length: AT_ONCE }, request);

/** A job of the report at the print budget's defaults, or of `body`. */
const job = (url: string, body = BUDGET) => sendJob(url, body);

const DEFAULTS: Record<string, Scenario> = {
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

const SETS: Record<string, Record<string, Scenario>> = { defaults: DEFAULTS, ceilings: CEILINGS };
/** The scenarios of `names`, a comma-separated list, or all of them; an unknown name fails. */
function only(scenarios: Record<string, Scenario>, names: string): Record<string, Scenario> {
  if (names === "") return scenarios;
  return Object.fromEntries(
    names.split(",").map((given) => {
      const name = given.trim();
      const scenario = scenarios[name];
      if (scenario === undefined) throw new Error(`the set has no scenario ${name}`);
      return [name, scenario];
    }),
  );
}

/** The scenarios of `--set`; any other name than those of SETS fails before anything runs. */
function scenariosOf(set: string): Record<string, Scenario> {
  const scenarios = SETS[set];
  if (scenarios === undefined) throw new Error(`--set is "defaults" or "ceilings", not ${set}`);
  return scenarios;
}
const SCENARIOS = only(scenariosOf(options.set), options.only);

/**
 * The image a scenario runs in: its own, the one with the ceilings lifted where the server would
 * refuse its settings (a limit past its ceiling), or the one given with --image.
 */
const imageOf = ({ env, image }: Scenario) => image ?? imageFor(env) ?? options.image;
const NONE: Scenario = { env: [], send: () => [] };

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
  const chosen = SCENARIOS[scenario] ?? NONE;
  const { env, send: requests } = chosen;
  const image = imageOf(chosen);
  const started = performance.now();
  const { id, url } = startContainer(env, image);
  try {
    await untilReady(url);
    const readyMs = Math.round(performance.now() - started);
    await send(url, "/v1/render", INVOICE);
    const baseMib = Math.round(Number(cgroup(id, "memory.current")) / MIB);
    const begun = performance.now();
    const all = Promise.all(requests(url).map((sent) => sent.catch(broken)));
    const probe = slowestHealth(url, all);
    const seen = await all;
    const ms = Math.round(performance.now() - begun);
    const health = await probe;
    const line = startedLine(id);
    // a stopped container's cgroup cannot be read any more: the kernel's verdict comes from Docker
    const [running, oomKilled] = docker(
      "inspect",
      "--format",
      "{{.State.Running}} {{.State.OOMKilled}}",
      id,
    ).split(" ");
    const serverDied = running !== "true";
    return {
      scenario,
      slots: line.slots,
      slotsFrom: line.slotsFrom,
      readyMs,
      baseMib,
      peakMib: Math.round(Number(cgroup(id, "memory.peak")) / MIB),
      oomKills: serverDied
        ? Number(oomKilled === "true")
        : field(cgroup(id, "memory.events"), "oom_kill"),
      throttledMs: Math.round(field(cgroup(id, "cpu.stat"), "throttled_usec") / 1000),
      serverDied,
      ...health,
      requests: seen,
      ms,
    };
  } finally {
    docker("rm", "--force", id);
  }
}

/** A scenario whose measurement failed before its results: one request with the reason. */
const unmeasured = (scenario: string, error: unknown): Measured => ({
  scenario,
  slots: undefined,
  slotsFrom: undefined,
  readyMs: 0,
  baseMib: 0,
  peakMib: 0,
  oomKills: 0,
  throttledMs: 0,
  serverDied: false,
  healthMs: 0,
  healthFailed: 0,
  requests: [broken(error)],
  ms: 0,
});

const results: Measured[] = [];
mkdirSync(options.out, { recursive: true });
for (const image of new Set(Object.values(SCENARIOS).map(imageOf))) {
  if (isRaisedImage(image)) buildRaisedImage(options.image, image);
}
const name = `${options.cpus}cpu-${options.memory}`;
const summarise = () =>
  summaryOf(
    `${options.cpus} CPU, ${options.memory} memory, ${options.runs} runs`,
    Object.keys(SCENARIOS),
    results,
  );
for (let run = 0; run < Number(options.runs); run += 1) {
  for (const scenario of Object.keys(SCENARIOS)) {
    // a scenario that cannot even be measured, such as a server that never got ready, is noted
    // as such, so the scenarios after it still run
    results.push(await measure(scenario).catch((error: unknown) => unmeasured(scenario, error)));
    // written after each scenario, so a run that breaks off keeps what it measured
    writeFileSync(join(options.out, `${name}.json`), JSON.stringify(results, null, 2));
    writeFileSync(join(options.out, `${name}.md`), summarise());
  }
}
const summary = summarise();
if (process.env.GITHUB_STEP_SUMMARY !== undefined)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
process.stdout.write(summary);
