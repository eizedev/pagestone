// What a caller of the server reads when a render could not finish: the setting that limited it,
// and the way to render it anyway, a job, which renders without a waiting connection (decision
// on #313). A render on a route or an MCP call stops at limits.jobTimeoutMs, its wait included; a
// job at its own jobs.timeoutMs. A check has no job to go to.
import { JobTimeoutError, type Branding } from "../engine/index.ts";
import { HttpProblem, problemOfError, type Problem } from "./problem.ts";

/** The way to a job, for a caller who reaches it as `how`, without waiting on its `connection`. */
const asJob = (how: string, connection: string) =>
  `${how}: a job renders without a waiting ${connection}, within jobs.timeoutMs.`;

/** The hint of work that took longer than `setting`, followed by `more`, if any. */
const smaller = (setting: string, more = "", work = "Render") =>
  `${work} a smaller report, or ask the operator to raise ${setting}.${more}`;

/** The hints, by where the render ran. */
export const TIMEOUT_HINTS = {
  route: smaller(
    "limits.jobTimeoutMs",
    ` Or ${asJob("send the request to /v1/jobs", "connection")}`,
  ),
  mcp: smaller("limits.jobTimeoutMs", ` Or ${asJob("start it with start_job", "call")}`),
  job: smaller("jobs.timeoutMs"),
  check: smaller("limits.jobTimeoutMs", "", "Check"),
} as const;

/** `problem` with `hint`, the way to render the request anyway or the setting that stopped it. */
const toJobs = (problem: Problem, hint: string, headers?: Readonly<Record<string, string>>) =>
  // every field of the problem, its type, title and status the same again
  new HttpProblem({ ...problem, hint }, headers);

/** `error`; past its time limit, as the problem with `hint`. */
export function timedOut(error: unknown, branding: Branding, hint: string): unknown {
  return error instanceof JobTimeoutError ? toJobs(problemOfError(error, branding), hint) : error;
}

/**
 * Throws `error` of a render on a route; past its time limit or without room on the server, with
 * the way to render it anyway.
 */
export function viaJobs(error: unknown, branding: Branding): never {
  if (error instanceof JobTimeoutError) throw timedOut(error, branding, TIMEOUT_HINTS.route);
  if (error instanceof HttpProblem && error.problem.code === "server-busy") {
    throw toJobs(error.problem, asJob("Send the request to /v1/jobs", "connection"), error.headers);
  }
  throw error;
}
