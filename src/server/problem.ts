// Errors as RFC 9457 Problem Details: the same fields as `pagestone render --json` writes, with
// `message` as the standard `detail`, and the status its code's entry names (src/engine/codes/).
// `type` is always `about:blank`: the code in `code` is what a caller matches on, the same on every
// installation (decision on #31). Nothing from the request reaches an answer the engine did not
// put there itself: an error the server does not know is `internal-error`, with its kind only.
import {
  codeEntry,
  describeError,
  withCodeDocs,
  type Code,
  type Branding,
  type BudgetProblem,
  type JobStep,
  type RenderWarning,
  type SchemaError,
} from "../engine/index.ts";

/** A problem as the server answers it. */
export interface Problem {
  readonly type: "about:blank";
  readonly title: string;
  readonly status: number;
  readonly code: Code;
  readonly detail: string;
  readonly path?: string;
  readonly hint?: string;
  readonly docs?: string;
  /** For `request-invalid`: every error validation found. */
  readonly errors?: readonly SchemaError[];
  /** For `report-too-large`: the limit of the print budget the report is over. */
  readonly budget?: BudgetProblem;
  /** For `block-view`: every issue of the pivot's view, as pivotkit's code and its place. */
  readonly issues?: readonly { readonly code: string; readonly path: string }[];
  /** For `render-warnings`: the warnings the render stopped on. */
  readonly warnings?: readonly RenderWarning[];
  /** The request's id, as its X-Request-Id and its log line give it. */
  readonly requestId?: string;
  /** For `insufficient-scope`: the scope the route needs. */
  readonly scope?: string;
  /** For `job-timeout`: the step that was running when the time ran out. */
  readonly step?: JobStep;
}

/** The fields of a problem besides those its status gives. */
type Fields = Omit<Problem, "type" | "title" | "status">;

/** A problem the server raises itself, such as a body over its limit; thrown, then answered. */
export class HttpProblem extends Error {
  readonly problem: Problem;
  /** Headers the answer needs, such as `Allow` for 405. */
  readonly headers: Readonly<Record<string, string>>;
  /**
   * The system's error code behind it, such as ENOSPC, for the request's log line only: never
   * part of the answer.
   */
  readonly systemError: string | undefined;
  /** The report on the server the request named, once the server has it, for the log line only. */
  readonly report: string | undefined;

  constructor(
    fields: Fields,
    headers: Readonly<Record<string, string>> = {},
    logged: {
      readonly systemError?: string | undefined;
      readonly report?: string | undefined;
    } = {},
  ) {
    super(fields.detail);
    this.name = "HttpProblem";
    this.problem = problemOf(fields);
    this.headers = headers;
    this.systemError = logged.systemError;
    this.report = logged.report;
  }
}

/**
 * The system's error code of a failed file operation, such as ENOSPC: a fixed name of Node.js's
 * that holds no path, unlike its message.
 */
export function systemErrorOf(error: unknown): string | undefined {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return typeof code === "string" && /^E[A-Z0-9]{1,15}$/.test(code) ? code : undefined;
}

/**
 * The title of each status the server answers with, as RFC 9110 names it. A table of its own, so
 * a title does not change with the Node.js version.
 */
const TITLES: Readonly<Record<number, string>> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  409: "Conflict",
  413: "Content Too Large",
  415: "Unsupported Media Type",
  422: "Unprocessable Content",
  429: "Too Many Requests",
  500: "Internal Server Error",
  503: "Service Unavailable",
};

/**
 * The status of `code`, as its entry in the catalogue of codes names it: the one place a code's
 * status is set (docs/versioning.md keeps it). A code without a status is no answer of the server.
 */
function statusOf(code: Code): number {
  const status = codeEntry(code)?.status;
  if (status === undefined) throw new TypeError(`The code ${code} is no answer of the server.`);
  return status;
}

/** The problem of `fields`, with its code's status and titled after it. */
export function problemOf(fields: Fields): Problem {
  const status = statusOf(fields.code);
  return { type: "about:blank", title: TITLES[status] ?? "Error", status, ...fields };
}

/**
 * The problem of any error a request ran into. The engine's own errors keep their code, path and
 * docs link (describeError), and their code gives the status: 422 when the request cannot be
 * rendered as sent, 503 when the print engine failed on its own. Anything else is 500
 * `internal-error`, which names only the error's kind, never its message.
 */
export function problemOfError(error: unknown, branding: Branding): Problem {
  if (error instanceof HttpProblem) return withCodeDocs(error.problem, branding);
  const described = describeError(error, branding);
  if (described !== undefined) {
    const { message, ...fields } = described;
    return problemOf({ ...fields, detail: message });
  }
  return withCodeDocs(internal(error), branding);
}

/** The problem of an error nobody planned for: its kind and what to do, nothing of the request. */
function internal(error: unknown): Problem {
  const kind = error instanceof Error ? error.name : typeof error;
  return problemOf({
    code: "internal-error",
    detail: `An unexpected error (${kind}) stopped the request.`,
    hint: "This is a bug in the server. Report it with the requestId of this answer.",
  });
}

/** The answer to a request the server has no room for now: come back after `retryAfter` seconds. */
export function busy(detail: string, retryAfter: string, hint?: string): HttpProblem {
  const problem = { code: "server-busy" as const, detail, ...(hint === undefined ? {} : { hint }) };
  return new HttpProblem(problem, { "retry-after": retryAfter });
}
