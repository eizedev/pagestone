// Measures what the REST server in its container image can carry (#33, #277): the memory with
// nothing to do, one render at the print budget's defaults, and ten requests at once, synchronous
// and as jobs, in a container limited by cgroups. The workflow capacity.yml runs it on GitHub's
// runners at 1 CPU / 1 GiB and at 2 CPUs / 2 GiB; docs/reference/operations.md#capacity has the
// results and the defaults taken from them. Each scenario runs in a fresh container, so its memory
// peak is its own; each runs `--runs` times, and the summary gives the median and the range.
//
//   docker build --file docker/Dockerfile --tag pagestone .
//   node scripts/capacity.ts --image pagestone --cpus 1 --memory 1g --runs 3 --out capacity
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { budgetRequest } from "./capacity-request.ts";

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
  requests: Seen[];
  ms: number;
}

const docker = (...args: string[]) =>
  execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** Starts the server's container with the cgroup limits and the Compose file's hardening. */
function startContainer(): { id: string; url: string } {
  const id = docker(
    ...["run", "--detach", "--cpus", options.cpus, "--memory", options.memory],
    ...["--memory-swap", options.memory, "--pids-limit", "512", "--read-only"],
    ...["--tmpfs", "/tmp:size=512m,mode=1777", "--cap-drop", "ALL"],
    ...["--security-opt", "no-new-privileges:true"],
    ...["--security-opt", "seccomp=docker/seccomp.json"],
    ...["--env", "PAGESTONE_SERVER_ALLOW_UNAUTHENTICATED=true"],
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
async function job(url: string): Promise<Seen> {
  const begun = performance.now();
  const created = await fetch(`${url}/v1/jobs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: BUDGET,
  });
  const body = (await created.json()) as { id?: string; code?: string };
  const seen = (status: number, code?: string): Seen => ({
    status,
    firstByteMs: 0,
    totalMs: Math.round(performance.now() - begun),
    bytes: 0,
    retryAfter: created.headers.get("retry-after"),
    ...(code === undefined ? {} : { code }),
  });
  if (created.status !== 202 || body.id === undefined) return seen(created.status, body.code);
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    const status = (await (await fetch(`${url}/v1/jobs/${body.id}`)).json()) as { state: string };
    if (["succeeded", "failed", "cancelled"].includes(status.state)) {
      return seen(status.state === "succeeded" ? 200 : 500, status.state);
    }
  }
}

/** The requests of each scenario, sent at once. */
const SCENARIOS: Record<string, (url: string) => Promise<Seen>[]> = {
  one: (url) => [send(url, "/v1/render", BUDGET)],
  "ten-sync": (url) => Array.from({ length: AT_ONCE }, () => send(url, "/v1/render", BUDGET)),
  "ten-small": (url) => Array.from({ length: AT_ONCE }, () => send(url, "/v1/render", INVOICE)),
  "ten-jobs": (url) => Array.from({ length: AT_ONCE }, () => job(url)),
};

/** Runs one scenario in a fresh container, after one small render to warm it up. */
async function measure(scenario: string): Promise<Measured> {
  const { id, url } = startContainer();
  try {
    await untilReady(url);
    await send(url, "/v1/render", INVOICE);
    const baseMib = Math.round(Number(cgroup(id, "memory.current")) / MIB);
    const begun = performance.now();
    const requests = await Promise.all(SCENARIOS[scenario]?.(url) ?? []);
    const ms = Math.round(performance.now() - begun);
    const started =
      docker("logs", id)
        .split("\n")
        .map((line) => {
          try {
            return JSON.parse(line) as Record<string, unknown>;
          } catch {
            return {};
          }
        })
        .find((line) => line.msg === "started") ?? {};
    return {
      scenario,
      slots: started.slots,
      slotsFrom: started.slotsFrom,
      baseMib,
      peakMib: Math.round(Number(cgroup(id, "memory.peak")) / MIB),
      oomKills: field(cgroup(id, "memory.events"), "oom_kill"),
      throttledMs: Math.round(field(cgroup(id, "cpu.stat"), "throttled_usec") / 1000),
      requests,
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
    String(runs.reduce((sum, run) => sum + run.oomKills, 0)),
    ok[0]?.bytes ? String(Math.round(ok[0].bytes / 1024)) : "-",
  ].join(" | ");
}

const results: Measured[] = [];
for (let run = 0; run < Number(options.runs); run += 1) {
  for (const scenario of Object.keys(SCENARIOS)) results.push(await measure(scenario));
}
mkdirSync(options.out, { recursive: true });
const name = `${options.cpus}cpu-${options.memory}`;
writeFileSync(join(options.out, `${name}.json`), JSON.stringify(results, null, 2));
const summary = [
  `### ${options.cpus} CPU, ${options.memory} memory, ${options.runs} runs`,
  "",
  "Median (range) over the runs. Requests per run by status; times of the requests answered 200, in ms.",
  "",
  "| Scenario | Slots | Base MiB | Peak MiB | Statuses | Request ms | Scenario ms | Retry-After | Throttled ms | OOM kills | PDF KiB |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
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
