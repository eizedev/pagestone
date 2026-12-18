// The MCP tools' service over HTTP, bound to one caller (src/mcp/service.ts): the same checks,
// render, wait list and jobs as REST, so a model's call and a REST request share every limit.
// A render_report counts as a job of its caller from its start, and its PDF is kept as a finished job; the link of render_report and of a job that
// succeeded opens it with a download key of its own, as a user's client has no token.
import { JobTimeoutError } from "../../engine/index.ts";
import {
  checkRequest,
  validated,
  type JobStatus,
  type McpService,
  type Outcome,
  type ToolProblem,
} from "../../mcp/index.ts";
import type { JobRecord } from "../jobs/store.ts";
import { statusOf } from "../jobs/routes.ts";
import { HttpProblem, problemOfError } from "../problem.ts";
import { render } from "../render.ts";
import type { Routes } from "../routes.ts";

/** Who calls, and where the links of their PDFs point. */
export interface McpCaller {
  /** The owner of the jobs the caller creates (Routes.ownerOf). */
  readonly owner: string;
  /** The caller's turn in the wait list (Routes.callerOf). */
  readonly caller: string;
  /** The origin the caller reached the server at, such as http://localhost:8080. */
  readonly origin: string;
  /** Aborts when the caller goes away or cancels the call. */
  readonly signal: AbortSignal;
  /** Notes a failed call's problem code for the request's log line. */
  readonly failed: (code: string) => void;
}

/** The problem of `error` as a tool result carries it, with Retry-After as retryAfterSeconds. */
function toolProblem(error: unknown, routes: Routes): ToolProblem {
  const problem = problemOfError(error, routes.branding);
  const retry = error instanceof HttpProblem ? error.headers["retry-after"] : undefined;
  const hint =
    error instanceof JobTimeoutError
      ? "Start it with start_job: a job renders without a waiting call, within jobs.timeoutMs."
      : problem.hint;
  return {
    ...problem,
    ...(hint === undefined ? {} : { hint }),
    ...(retry === undefined ? {} : { retryAfterSeconds: Number(retry) }),
  };
}

/** The outcome of `work`, or the problem it threw, noted for the log by `at`. */
async function outcome<T>(
  work: () => Promise<T>,
  routes: Routes,
  at: McpCaller,
): Promise<Outcome<T>> {
  try {
    return { value: await work() };
  } catch (error) {
    const problem = toolProblem(error, routes);
    at.failed(problem.code);
    return { problem };
  }
}

/**
 * A job's status as the tools return it, with a link to its PDF once it succeeded: a new download
 * key, so the user's client opens it without the token (jobs/downloads.ts).
 */
function jobStatus(record: JobRecord, origin: string, routes: Routes): JobStatus {
  const status = statusOf(record) as Omit<JobStatus, "result">;
  if (record.bytes === undefined) return status;
  const { key, until } = routes.jobs.downloads.issue(record.id, record.expiresAt);
  const result = {
    uri: `${origin}/v1/downloads/${key}`,
    name: `report-${record.id}.pdf`,
    bytes: record.bytes,
    expiresAt: new Date(until).toISOString(),
  };
  return { ...status, result };
}

/** A checked request as the render takes it, or the problem REST would answer with. */
function sentOf(request: unknown, limit: number) {
  const checked = checkRequest(request, limit);
  if ("problem" in checked) {
    const { code } = checked.problem;
    throw new HttpProblem(code === "request-too-large" ? 413 : 422, checked.problem);
  }
  return { request: checked.value, contents: new Map<string, Uint8Array>() };
}

/** The tools' service for one caller of the server of `routes`. */
export function httpService(routes: Routes, at: McpCaller): McpService {
  const limit = routes.settings.requestBytes;
  const job = (work: () => Promise<JobRecord>) =>
    outcome(async () => jobStatus(await work(), at.origin, routes), routes, at);
  return {
    validate: async (request) => {
      const checked = await validated(request, limit);
      if ("problem" in checked) at.failed(checked.problem.code);
      return checked;
    },
    render: (request, signal) =>
      outcome(
        async () => {
          const gone = AbortSignal.any([signal, at.signal]);
          const sent = sentOf(request, limit);
          const record = await routes.jobs.keep(at.owner, () =>
            render(sent, routes, gone, at.caller, { stopRender: true }),
          );
          const { result } = jobStatus(record, at.origin, routes);
          // the stored PDFs had no room for it: the problem a job would have recorded
          if (result === undefined) throw problemError(record);
          return { ...result, jobId: record.id };
        },
        routes,
        at,
      ),
    jobs: {
      start: (request) => job(() => routes.jobs.create(at.owner, sentOf(request, limit))),
      get: (id) => job(() => routes.jobs.get(at.owner, id)),
      cancel: (id) =>
        outcome(
          async () => {
            const { state } = await routes.jobs.get(at.owner, id);
            await routes.jobs.cancel(at.owner, id);
            const waiting = state === "queued" || state === "running";
            return { id, done: waiting ? ("cancelled" as const) : ("removed" as const) };
          },
          routes,
          at,
        ),
    },
  };
}

/** The problem a finished job without a PDF recorded, to throw. */
function problemError(record: JobRecord): HttpProblem {
  const problem = record.problem ?? { status: 500, code: "internal", detail: "No PDF was kept." };
  return new HttpProblem(problem.status, problem);
}
