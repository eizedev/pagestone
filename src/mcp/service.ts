// What the MCP tools need from the program that serves them (docs/reference/mcp.md): the command
// line over stdio, the REST server over HTTP. The tools here are the protocol's side only; checking,
// rendering, storing a PDF and the jobs are the host's, passed in as an McpService bound to one
// caller. So this part imports only the engine and the SDK, and cli and server import it.
import type {
  Code,
  JobState,
  ListedVersion,
  RenderWarning,
  BroughtBack,
  ReportSummary,
  Scope,
  TrashedReport,
} from "../engine/index.ts";

/**
 * A request that failed, as REST answers it in Problem Details (docs/reference/rest-api.md):
 * its `code` and `detail` always, and the fields of the problem it has, such as `errors`, `path`,
 * `hint` or `retryAfterSeconds` for a full wait list.
 */
export interface ToolProblem {
  readonly code: Code;
  readonly detail: string;
  readonly hint?: string;
  readonly retryAfterSeconds?: number;
  /** For `render-warnings`: the warnings the render stopped on. */
  readonly warnings?: readonly RenderWarning[];
  readonly [field: string]: unknown;
}

/** What a host answers: the tool's JSON, or the problem of a request that failed. */
export type Outcome<T> = { readonly value: T } | { readonly problem: ToolProblem };

/** A PDF the host keeps for the caller: where it is, its size, and until when it stays. */
export interface StoredPdf {
  /** An absolute address: a file:// URI over stdio, a download link over HTTP. */
  readonly uri: string;
  /** A file name for the client to show. */
  readonly name: string;
  readonly bytes: number;
  /** When it is removed, as ISO 8601; a file over stdio stays. */
  readonly expiresAt?: string;
  /** The finished job that keeps it, where the host has jobs. */
  readonly jobId?: string;
  /** The report's warnings, when it printed with any (docs/reference/problems.md). */
  readonly warnings?: readonly RenderWarning[];
}

/** The status of a job, as GET /v1/jobs/{id} answers it, with its PDF once it succeeded. */
export interface JobStatus {
  /** The job's id, named as render_report's result and the job tools' input name it. */
  readonly jobId: string;
  readonly state: JobState;
  readonly createdAt: string;
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly expiresAt?: string;
  readonly problem?: ToolProblem;
  readonly result?: StoredPdf;
  /** The warnings of a job that printed with any. */
  readonly warnings?: readonly RenderWarning[];
}

/**
 * What validate_report answers for a valid request: with the warnings of what would print. REST's
 * POST /v1/validate and `pagestone validate --json` answer the same.
 */
export interface Validity {
  readonly valid: true;
  readonly warnings?: readonly RenderWarning[];
}

/** The answer for a valid request with these warnings: `warnings` only when there are any. */
export function validity(warnings: readonly RenderWarning[]): Validity {
  return warnings.length === 0 ? { valid: true } : { valid: true, warnings };
}

/** The jobs of one caller: only over HTTP, where a job outlives the call that started it. */
export interface McpJobs {
  start(request: unknown): Promise<Outcome<JobStatus>>;
  get(id: string): Promise<Outcome<JobStatus>>;
  /** Cancels a job that waits or renders, or removes a finished one with its PDF. */
  cancel(
    id: string,
  ): Promise<Outcome<{ readonly jobId: string; readonly done: "cancelled" | "removed" }>>;
}

/** An uploaded report as a model reads it, with the versions there are. */
interface UploadedReport {
  readonly name: string;
  readonly version: number;
  readonly report: object;
  readonly versions: readonly ListedVersion[];
}

/** The uploaded reports as one caller may use them: only on a server that takes uploads. */
export interface McpUploads {
  read(name: string, version?: number): Promise<Outcome<UploadedReport>>;
  create(name: string, report: unknown): Promise<Outcome<ReportSummary>>;
  /** Keeps a new version, unless `basedOn` is not the newest one any more. */
  replace(name: string, report: unknown, basedOn: number): Promise<Outcome<ReportSummary>>;
  share(name: string, shared: boolean): Promise<Outcome<ReportSummary>>;
  takeOver(name: string, version: number): Promise<Outcome<ReportSummary>>;
  remove(name: string): Promise<Outcome<{ readonly name: string; readonly done: "deleted" }>>;
  trash(): Promise<Outcome<{ readonly reports: readonly TrashedReport[] }>>;
  bringBack(name: string): Promise<Outcome<BroughtBack>>;
}

/** Which reports list_reports is asked for: those of an area, or one by its name. */
export interface ReportsWanted {
  readonly area?: string;
  readonly name?: string;
}

/** What the tools of one caller do, bound to that caller by the host. */
export interface McpService {
  /**
   * Checks a render request as POST /v1/validate does: against the schemas, then its data and
   * blocks as a render reads them, without printing.
   */
  validate(request: unknown, signal: AbortSignal): Promise<Outcome<Validity>>;
  /** Renders a request within the time limit of a synchronous render and keeps the PDF. */
  render(request: unknown, signal: AbortSignal): Promise<Outcome<StoredPdf>>;
  /**
   * The reports on the server a request may name, as GET /v1/reports answers them. On a server that
   * takes uploads, those `only` names, within the room a model has.
   */
  reports(only: ReportsWanted): Outcome<object> | Promise<Outcome<object>>;
  /** The templates a request may name, as GET /v1/templates answers them. */
  templates(): Outcome<object>;
  /** The caller's jobs; none over stdio. */
  readonly jobs?: McpJobs;
  /** The uploaded reports; none over stdio, and on a server that takes no uploads. */
  readonly uploads?: McpUploads | undefined;
  /** What the caller may do; undefined where everyone may render, and nothing else is offered. */
  readonly scopes?: ReadonlySet<Scope>;
  /**
   * A problem the tools found before the host ran anything, such as arguments that do not match a
   * tool's input schema, as the host answers it: over HTTP with REST's type, title and status where
   * REST has the code, and noted for the request's log line.
   */
  refused(problem: ToolProblem): ToolProblem;
}

/** How a host presents the server: its title from the branding, its version and schemas. */
export interface McpServerInfo {
  /** branding.name: the title a client shows. */
  readonly title: string;
  readonly version: string;
  /** The base of the schemas' $id, as the host serves them (schemaBaseUrl). */
  readonly schemaBase: string;
}
