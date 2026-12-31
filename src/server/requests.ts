// The log line of each request (docs/reference/operations.md#lines): its own id, which the answer
// carries as X-Request-Id and every problem as `requestId`, the trace id of a W3C traceparent, the
// route, the status, the outcome, the problem's code, place in the request (log-path.ts) and step,
// and the time it took. A line never holds the address's path or query, a header's value other than
// traceparent's trace id, or anything of the body: a caller types those, and they may hold a
// report's data. The health probes write no line.
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { codeEntry, type JobStep, type Scope } from "../engine/index.ts";
import type { Fields, Level, Log } from "./log.ts";
import { problemFields } from "./log-path.ts";
import { HttpProblem } from "./problem.ts";
import type { AuthReason } from "./auth/refusal.ts";
import { onClose } from "./closed.ts";
import { hasStalled } from "./connections.ts";

/** A request as the log knows it, from its first byte to its answer. */
export interface RequestScope {
  /** 11 random characters, in the answer's X-Request-Id and every problem it answers with. */
  readonly requestId: string;
  /** 32 hex characters: the trace id of a valid traceparent header, else a new one. */
  readonly traceId: string;
  /** The socket's peer, unless `log.address` is `off`. */
  readonly address: string | undefined;
  /** When it came, for `ms`. */
  readonly start: number;
}

/**
 * A W3C traceparent (Trace Context, level 1): version, trace id, parent id and flags, each lower-case
 * hex. Version 00 has these four fields only; a later version may add more after a dash.
 */
const TRACEPARENT = /^([\da-f]{2})-([\da-f]{32})-([\da-f]{16})-([\da-f]{2})(-.*)?$/;

/**
 * The trace id of a valid traceparent, or undefined. An id of zeros is invalid, as is version ff.
 * @internal exported for its test, which checks headers a fetch would not send.
 */
export function traceIdOf(header: string | string[] | undefined): string | undefined {
  if (typeof header !== "string") return undefined;
  const match = TRACEPARENT.exec(header.trim());
  if (match === null) return undefined;
  const [, version, traceId = "", parentId = "", , rest] = match;
  if (version === "ff" || (version === "00" && rest !== undefined)) return undefined;
  if (/^0+$/.test(traceId) || /^0+$/.test(parentId)) return undefined;
  return traceId;
}

/** The scope of a request that just came, with the address only when `address` is true. */
export function scopeOf(message: IncomingMessage, address: boolean): RequestScope {
  return {
    requestId: randomBytes(8).toString("base64url"),
    traceId: traceIdOf(message.headers.traceparent) ?? randomBytes(16).toString("hex"),
    address: address ? message.socket.remoteAddress : undefined,
    start: performance.now(),
  };
}

/** The scope's fields on each of its lines. */
export function scopeFields(scope: RequestScope): Fields {
  return { requestId: scope.requestId, traceId: scope.traceId, address: scope.address };
}

/** The level of a request's line by its status: info, warn for 4xx, error for 5xx. */
const levelOfStatus = (status: number): Level =>
  status >= 500 ? "error" : status >= 400 ? "warn" : "info";

/**
 * The level of a request's line, by its status, or without one by why it has none. A path or
 * method nobody serves is debug. A tool call that failed answers 200 with its problem in the
 * result, so it takes the level of the status the problem has over REST, and warn for a problem
 * without one: log.level warn keeps every failure.
 */
function lineLevel(status: number | undefined, { reason, tool, code }: Outcome): Level {
  if (status === undefined) return reason === "broken" ? "error" : "warn";
  if (reason === "not_found" || reason === "method_not_allowed") return "debug";
  if (tool !== undefined && code !== undefined && status < 400) {
    return levelOfStatus(codeEntry(code)?.status ?? 400);
  }
  return levelOfStatus(status);
}

/** What a request's line says beside its scope: the route it reached, if any, and its problem's code. */
export interface Outcome {
  /** The route, such as `POST /v1/render`: a fixed text, never the path the caller sent. */
  readonly route?: string | undefined;
  /** The code of the problem it answered with. */
  readonly code?: string | undefined;
  /** Its place, with the caller's names as `*` (log-path.ts). */
  readonly path?: string | undefined;
  /** For `job-timeout`: the step that ran out of time. */
  readonly step?: JobStep | undefined;
  /** For a request that reached no route: why, such as `not_found`. */
  readonly reason?: string | undefined;
  /** The name of the static token it signed in with; never the token or its hash. */
  readonly caller?: string | undefined;
  /** The name that owns what this token makes, where its entry sets one. */
  readonly owner?: string | undefined;
  /** What its token allows; undefined without sign-in. Not on the line. */
  readonly scopes?: ReadonlySet<Scope> | undefined;
  /** The user name its issuer's token gives, to show whose an uploaded report is. Not on the line. */
  readonly username?: string | undefined;
  /** Why it did not sign in, on a 401: a reason of a fixed list, never a value of the token. */
  readonly authReason?: AuthReason | undefined;
  /**
   * The issuer and the subject of the issuer's access token it signed in with. A token that did not
   * sign in has the configured issuer it was checked against, never a subject.
   */
  readonly issuer?: string | undefined;
  readonly subject?: string | undefined;
  /**
   * The job a request created or reached, once the server knows it is the caller's: an id from a
   * path that names no job of the caller is the caller's text and stays off the line.
   */
  readonly jobId?: string | undefined;
  /** The codes of the report's warnings, comma-separated, for a render or a check that had any. */
  readonly warnings?: string | undefined;
  /**
   * The report on the server the request named, once the server has it: a name nobody serves is
   * the caller's text and stays off the line.
   */
  readonly report?: string | undefined;
  /** The MCP tool a call to /mcp named, one of the tools' fixed names; its problem is in `code`. */
  readonly tool?: string | undefined;
  /** The system's error code behind its problem, such as ENOSPC: never a path. */
  readonly systemError?: string | undefined;
}

/** What a request's handler notes for its line while it runs. */
export type Said = { -readonly [K in keyof Outcome]: Outcome[K] };

/**
 * Notes the problem a request answered with for its line: its code, place and step, and the
 * system's error code of the `error` it came from, when it carries one.
 */
export function noteProblem(
  said: Said,
  problem: Parameters<typeof problemFields>[0],
  error?: unknown,
): void {
  Object.assign(said, problemFields(problem));
  const logged = error instanceof HttpProblem ? error : undefined;
  said.systemError = logged?.systemError;
  said.report ??= logged?.report;
}

/** What the line of a request without a whole answer says, by its reason. */
const UNANSWERED: Readonly<Record<string, string>> & { readonly gone: string } = {
  broken: "the answer broke off",
  stalled: "the caller stopped taking the answer",
  gone: "the caller went away",
};

/** Why `response` closed before all of it was taken, where the server did not break it off. */
const unanswered = ({ req }: ServerResponse) => (hasStalled(req.socket) ? "stalled" : "gone");

/**
 * Writes the line of a request once its answer is written or its connection closed: `request` for
 * one that reached a route, `refused` for one that did not, at debug for a path or method nobody
 * serves. A caller that went away before its answer ended gets `outcome` `error`, no status and
 * the reason `gone` at warn; one that stopped taking its answer, the reason `stalled`; an answer the
 * server broke off, the reason `broken` at error.
 * `outcome` gives undefined for a request that writes no line: a health probe.
 */
export function logOnClose(
  log: Log,
  scope: RequestScope,
  response: ServerResponse,
  outcome: () => Outcome | undefined,
): void {
  onClose(response, () => {
    const said = outcome();
    if (said === undefined) return;
    const { route, code, path, step, authReason, caller, issuer, subject, jobId, tool } = said;
    const { warnings, report, owner } = said;
    const error = said.systemError;
    const finished = response.writableFinished;
    const status = finished ? response.statusCode : undefined;
    const reason = finished ? said.reason : (said.reason ?? unanswered(response));
    // a tool call that failed answers 200 with its problem in the result
    const failed =
      status === undefined || status >= 400 || (tool !== undefined && code !== undefined);
    const event = route === undefined ? "refused" : "request";
    const level = lineLevel(status, said);
    const what = route ?? "request refused";
    const msg = finished
      ? `${what}: ${String(status)}${code === undefined ? "" : ` ${code}`}`
      : `${what}: ${UNANSWERED[reason ?? ""] ?? UNANSWERED.gone}`;
    log.write(level, event, msg, {
      ...scopeFields(scope),
      route,
      token: caller,
      owner,
      issuer,
      subject,
      jobId,
      report,
      tool,
      status,
      outcome: failed ? "error" : "ok",
      ...(failed ? { code, path, step, error } : {}),
      warnings,
      reason,
      authReason,
      ms: Math.round(performance.now() - scope.start),
    });
  });
}
