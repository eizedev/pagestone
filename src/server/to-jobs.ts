// A render a route cannot finish, answered with the way to render it anyway: a job, which renders
// without a waiting connection (decision on #313). The routes are in routes.ts.
import { JobTimeoutError, type Branding } from "../engine/index.ts";
import { HttpProblem, problemOfError, type Problem } from "./problem.ts";

/**
 * `problem` with the way to render the request anyway, after `why`, a sentence on what stopped it,
 * if any.
 */
function toJobs(
  problem: Problem,
  headers?: Readonly<Record<string, string>>,
  why = "",
): HttpProblem {
  // every field of the problem, its type, title and status the same again
  return new HttpProblem(
    {
      ...problem,
      hint: `${why}Send the request to /v1/jobs: a job renders without a waiting connection, within jobs.timeoutMs.`,
    },
    headers,
  );
}

/** `error`; past the time limit of a render, the setting that limited it and the way round. */
export function tooSlow(error: unknown, branding: Branding): unknown {
  if (!(error instanceof JobTimeoutError)) return error;
  const why = "limits.jobTimeoutMs limits a render here, its wait included. ";
  return toJobs(problemOfError(error, branding), undefined, why);
}

/** A render the server has no room or no time for, with the way to render it anyway. */
export function busyRender(error: unknown): never {
  if (error instanceof HttpProblem && error.problem.code === "server-busy") {
    throw toJobs(error.problem, error.headers);
  }
  throw error;
}
