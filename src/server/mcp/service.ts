// The MCP tools' service over HTTP, bound to one caller (src/mcp/service.ts): the same checks,
// render, wait list and jobs as REST, so a model's call and a REST request share every limit.
// A render_report counts as a linked PDF of its caller from its start, and its PDF is kept as a
// finished job for its link (Jobs.keep). The link of render_report and of a job that succeeded opens it with a download key of its
// own, as a user's client has no token.
import {
  codeEntry,
  JobTimeoutError,
  listTemplates,
  reportNamed,
  type RenderWarning,
  versionNamed,
} from "../../engine/index.ts";
import {
  checkRequest,
  type JobStatus,
  type McpJobs,
  type McpService,
  type Outcome,
  type ReportsWanted,
  type StoredPdf,
  type ToolProblem,
  type Validity,
  validity,
} from "../../mcp/index.ts";
import type { Sent } from "../body.ts";
import type { JobRecord } from "../jobs/store.ts";
import { statusOf } from "../jobs/routes.ts";
import { HttpProblem, problemOfError, systemErrorOf } from "../problem.ts";
import { timeoutHint } from "../timeouts.ts";
import { check, render } from "../render.ts";
import type { ReportCaller } from "../reports/reports.ts";
import type { Routes } from "../routes.ts";
import { listForModel, only } from "./list.ts";
import { uploadsFor } from "./uploads.ts";

/** Who calls, and where the links of their PDFs point. */
export interface McpCaller {
  /** The owner of the jobs the caller creates (Routes.ownerOf). */
  readonly owner: string;
  /** The caller, as the rules of the reports know them. */
  readonly reports: ReportCaller;
  /** The caller's turn in the wait list (Routes.callerOf). */
  readonly caller: string;
  /** The origin the caller reached the server at, such as http://localhost:8080. */
  readonly origin: string;
  /** Aborts when the caller goes away or cancels the call. */
  readonly signal: AbortSignal;
  /** Does the work of a call: its request is not over before the work ends (../closed.ts). */
  readonly during: <T>(work: () => Promise<T>) => Promise<T>;
  /** Notes a failed call's problem, and the error it came from, for the request's log line. */
  readonly failed: (problem: ToolProblem, error: unknown) => void;
  /** Notes the job a call created or reached, once it is the caller's, for the log line. */
  readonly reached: (jobId: string) => void;
  /** Notes the report on the server a call named, once the server has it, for the log line. */
  readonly named: (report: string | undefined) => void;
  /** Notes the report's warnings, for the log line's codes. */
  readonly warned: (warnings: readonly RenderWarning[]) => void;
}

/**
 * The problem of `error` as a tool result carries it, with Retry-After as retryAfterSeconds; a
 * call past its time limit with its setting, and a render with the way to a job.
 */
function toolProblem(error: unknown, routes: Routes, rendering = false): ToolProblem {
  const problem = problemOfError(error, routes.settings.branding);
  const retry = error instanceof HttpProblem ? error.headers["retry-after"] : undefined;
  const hint =
    error instanceof JobTimeoutError
      ? timeoutHint(rendering ? "mcp" : "check", error.limit)
      : problem.hint;
  return {
    ...problem,
    ...(hint === undefined ? {} : { hint }),
    ...(retry === undefined ? {} : { retryAfterSeconds: Number(retry) }),
  };
}

/** The outcome of `work`, a render or not, or the problem it threw, noted for the log by `at`. */
export async function outcome<T>(
  work: () => Promise<T>,
  routes: Routes,
  at: McpCaller,
  rendering = false,
): Promise<Outcome<T>> {
  try {
    return { value: await at.during(work) };
  } catch (error) {
    const problem = toolProblem(error, routes, rendering);
    at.failed(problem, error);
    if (problem.warnings !== undefined) at.warned(problem.warnings);
    return { problem };
  }
}

/**
 * A job's status as the tools return it, with a link to its PDF once it succeeded: a new download
 * key, so the user's client opens it without the token (jobs/downloads.ts).
 */
function jobStatus(record: JobRecord, origin: string, routes: Routes): JobStatus {
  // REST's `id`, as `jobId`: the name every tool gives a job, in results and inputs alike
  const { id, ...rest } = statusOf(record) as Omit<JobStatus, "jobId" | "result"> & { id: string };
  const status = { jobId: id, ...rest };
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

/**
 * A checked request of `at` as the render takes it, or the problem REST would answer with; the
 * report on the server it names is noted for the log either way.
 */
async function sentOf(request: unknown, routes: Routes, at: McpCaller): Promise<Sent> {
  const settings = await routes.reports.settingsFor(
    at.reports,
    reportNamed(request),
    versionNamed(request),
  );
  const checked = checkRequest(request, settings);
  const { report } = checked;
  at.named(report);
  if ("problem" in checked) throw new HttpProblem(checked.problem);
  return { request: checked.value, contents: new Map(), settings, ...(report && { report }) };
}

/**
 * Removes the kept job `id` of a caller that left before its link: nobody gets the link, so the job
 * holds no room until it expires. A removal that fails may leave the PDF in the jobs' folder, which
 * no limit counts and nothing removes before the stop: only the log can say so, by the system's
 * error alone, as its code would be internal-error each time. A job that is gone already left nothing.
 */
async function removeKept(routes: Routes, at: McpCaller, id: string): Promise<void> {
  try {
    await routes.jobs.cancel(at.owner, id);
  } catch (error) {
    if (error instanceof HttpProblem && error.problem.code === "job-not-found") return;
    routes.log.write(
      "warn",
      "job_not_removed",
      `The PDF of a caller that left could not be removed: ${id}.pdf may stay in the jobs' folder until the server stops.`,
      { jobId: id, outcome: "error", error: systemErrorOf(error) },
    );
  }
}

/**
 * Renders `request` for `at` as a job that runs while it waits (Jobs.keep): the link to its PDF
 * with the job's id. A caller gone before the link gets no job left behind.
 */
async function renderKept(
  routes: Routes,
  at: McpCaller,
  request: unknown,
  signal: AbortSignal,
): Promise<StoredPdf> {
  const gone = AbortSignal.any([signal, at.signal]);
  const sent = await sentOf(request, routes, at);
  const record = await routes.jobs.keep(at.owner, () =>
    render(sent, routes, gone, at.caller, { stopRender: true }),
  );
  at.reached(record.id);
  if (gone.aborted) {
    await removeKept(routes, at, record.id);
    throw gone.reason;
  }
  // a kept job always has its PDF (Jobs.keep)
  const { result, warnings } = jobStatus(record, at.origin, routes);
  if (warnings !== undefined) at.warned(warnings);
  return { ...(result as StoredPdf), jobId: record.id, ...(warnings && { warnings }) };
}

/** Checks `request` for `at` as POST /v1/validate does, in a turn and a place as a render. */
async function checked(
  routes: Routes,
  at: McpCaller,
  request: unknown,
  signal: AbortSignal,
): Promise<Validity> {
  const sent = await sentOf(request, routes, at);
  const stop = AbortSignal.any([signal, at.signal]);
  // a check its client cancels stops, as a render does (decision on #40)
  const warnings = await check(sent, routes, stop, at.caller, { stopRender: true });
  at.warned(warnings);
  return validity(warnings);
}

/** The job tools of `at`: REST's jobs, each answered with its status. */
function jobsOf(routes: Routes, at: McpCaller): McpJobs {
  const job = (work: () => Promise<JobRecord>) =>
    outcome(
      async () => {
        const record = await work();
        at.reached(record.id);
        return jobStatus(record, at.origin, routes);
      },
      routes,
      at,
    );
  return {
    start: (request) =>
      job(async () => routes.jobs.create(at.owner, await sentOf(request, routes, at))),
    get: (id) => job(() => routes.jobs.get(at.owner, id)),
    cancel: (id) =>
      outcome(
        async () => {
          const done = await routes.jobs.cancel(at.owner, id);
          at.reached(id);
          return { jobId: id, done };
        },
        routes,
        at,
      ),
  };
}

/** The reports for a model: all there are on a server without uploads, else what has room. */
async function reportsFor(
  { reports, uploads }: Routes,
  at: McpCaller,
  { area, name }: ReportsWanted,
): Promise<object> {
  const list = await reports.list(at.reports, area);
  if (uploads === undefined) return list;
  // one report is what a model asks for when the list had no room for it
  return name === undefined ? listForModel(list) : only(name, list);
}

/** The tools' service for one caller of the server of `routes`. */
export function httpService(routes: Routes, at: McpCaller): McpService {
  return {
    validate: (request, signal) => outcome(() => checked(routes, at, request, signal), routes, at),
    render: (request, signal) =>
      outcome(() => renderKept(routes, at, request, signal), routes, at, true),
    reports: (only) => outcome(() => reportsFor(routes, at, only), routes, at),
    templates: () => ({ value: listTemplates(routes.folders.settings.templates) }),
    jobs: jobsOf(routes, at),
    scopes: at.reports.scopes,
    uploads: routes.uploads && uploadsFor(routes.uploads, at, (work) => outcome(work, routes, at)),
    refused: (problem) => {
      // a code no REST answer carries, such as schema-block-unknown, goes out as the tools wrote it
      if (codeEntry(problem.code)?.status === undefined) {
        at.failed(problem, undefined);
        return problem;
      }
      const error = new HttpProblem(problem);
      const typed = toolProblem(error, routes);
      at.failed(typed, error);
      return typed;
    },
  };
}
