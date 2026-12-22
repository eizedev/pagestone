// What a caller of the server reads when a render could not finish: the setting that limited it,
// and the way to render it anyway, a job, which renders without a waiting connection (decision
// on #313). A render on a route or an MCP call stops at limits.jobTimeoutMs, its wait included; a
// job at its own jobs.timeoutMs. A check has no job to go to.
import { JobTimeoutError, limitHint, type Branding, type LimitAdvice } from "../engine/index.ts";
import { HttpProblem, problemOfError, type Problem } from "./problem.ts";

/** The hint of a render on a route the server has no room for. */
const BUSY_HINT =
  "Send the request to /v1/jobs: a job renders without a waiting connection, within jobs.timeoutMs.";

/** What to do about a render or a check past its time limit, by where it ran. */
const TIMEOUTS = {
  route: { ways: ["Render a smaller report"], setting: "limits.jobTimeoutMs" },
  mcp: { ways: ["Render a smaller report"], setting: "limits.jobTimeoutMs" },
  job: { ways: ["Render a smaller report"], setting: "jobs.timeoutMs" },
  example: { ways: ["Open the example again in a minute"], setting: "limits.jobTimeoutMs" },
  check: { ways: ["Check a smaller report"], setting: "limits.jobTimeoutMs" },
} as const satisfies Record<string, LimitAdvice>;

/** The way to render it anyway, where a job can. */
const AS_JOB: Partial<Record<keyof typeof TIMEOUTS, string>> = {
  route:
    " Or send the request to /v1/jobs: a job renders without a waiting connection, within jobs.timeoutMs.",
  mcp: " Or start it with start_job: a job renders without a waiting call, within jobs.timeoutMs.",
};

/** The hint of work that ran past `limit` ms at `place`; without a limit, one still to be raised. */
export const timeoutHint = (place: keyof typeof TIMEOUTS, limit?: number): string =>
  limitHint(TIMEOUTS[place], limit) + (AS_JOB[place] ?? "");

/** `problem` with `hint`, the way to render the request anyway or the setting that stopped it. */
const withHint = (problem: Problem, hint: string, headers?: Readonly<Record<string, string>>) =>
  // every field of the problem, its type, title and status the same again
  new HttpProblem({ ...problem, hint }, headers);

/** Whether `error` says that the server had no room. */
const isBusy = (error: unknown): error is HttpProblem =>
  error instanceof HttpProblem && error.problem.code === "server-busy";

/** Whether a render that failed with `error` never began: no room, or no turn within its limit. */
export const neverBegan = (error: unknown): boolean =>
  isBusy(error) || (error instanceof JobTimeoutError && error.step === "queue");

/** `error`; past its time limit, as the problem with the hint of `place`. */
export function timedOut(error: unknown, branding: Branding, place: keyof typeof TIMEOUTS) {
  if (!(error instanceof JobTimeoutError)) return error;
  return withHint(problemOfError(error, branding), timeoutHint(place, error.limit));
}

/** `error` of an example's render, with what its reader in a browser can do. */
export function exampleProblem(error: unknown, branding: Branding) {
  const again = "Open the example again in a few seconds.";
  if (isBusy(error)) return withHint(error.problem, again, error.headers);
  if (neverBegan(error)) return withHint(problemOfError(error, branding), again);
  return timedOut(error, branding, "example");
}

/**
 * Throws `error` of a render on a route; past its time limit or without room on the server, with
 * the way to render it anyway.
 */
export function viaJobs(error: unknown, branding: Branding): never {
  if (error instanceof JobTimeoutError) throw timedOut(error, branding, "route");
  if (isBusy(error)) {
    throw withHint(error.problem, BUSY_HINT, error.headers);
  }
  throw error;
}
