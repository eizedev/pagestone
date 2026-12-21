// What a caller of the server reads when a render could not finish: the setting that limited it,
// and the way to render it anyway, a job, which renders without a waiting connection (decision
// on #313). A render on a route or an MCP call stops at limits.jobTimeoutMs, its wait included; a
// job at its own jobs.timeoutMs. A check has no job to go to.
import { JobTimeoutError, type Branding } from "../engine/index.ts";
import { HttpProblem, problemOfError, type Problem } from "./problem.ts";

/** The hint of a render on a route the server has no room for. */
const BUSY_HINT =
  "Send the request to /v1/jobs: a job renders without a waiting connection, within jobs.timeoutMs.";

/** The hints, by where the work ran past its time limit. */
export const TIMEOUT_HINTS = {
  route:
    "Render a smaller report, or ask the operator to raise limits.jobTimeoutMs. Or send the request to /v1/jobs: a job renders without a waiting connection, within jobs.timeoutMs.",
  mcp: "Render a smaller report, or ask the operator to raise limits.jobTimeoutMs. Or start it with start_job: a job renders without a waiting call, within jobs.timeoutMs.",
  job: "Render a smaller report, or ask the operator to raise jobs.timeoutMs.",
  example: "Try it again, or ask the operator to raise limits.jobTimeoutMs.",
  check: "Check a smaller report, or ask the operator to raise limits.jobTimeoutMs.",
} as const;

/** `problem` with `hint`, the way to render the request anyway or the setting that stopped it. */
const withHint = (problem: Problem, hint: string, headers?: Readonly<Record<string, string>>) =>
  // every field of the problem, its type, title and status the same again
  new HttpProblem({ ...problem, hint }, headers);

/** `error`; past its time limit, as the problem with `hint`. */
export function timedOut(error: unknown, branding: Branding, hint: string): unknown {
  return error instanceof JobTimeoutError ? withHint(problemOfError(error, branding), hint) : error;
}

/**
 * Throws `error` of a render on a route; past its time limit or without room on the server, with
 * the way to render it anyway.
 */
export function viaJobs(error: unknown, branding: Branding): never {
  if (error instanceof JobTimeoutError) throw timedOut(error, branding, TIMEOUT_HINTS.route);
  if (error instanceof HttpProblem && error.problem.code === "server-busy") {
    throw withHint(error.problem, BUSY_HINT, error.headers);
  }
  throw error;
}
