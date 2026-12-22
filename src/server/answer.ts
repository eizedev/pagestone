// How the server writes an answer: JSON, a rendered PDF or a problem, marked not to be stored, since an answer
// belongs to the one request that asked for it. A problem carries the request's id, which handle
// (routes.ts) sets as X-Request-Id before anything else. routes.ts and the job routes
// (jobs/routes.ts) share it.
import type { ServerResponse } from "node:http";
import type { Problem } from "./problem.ts";
import type { Rendered } from "./render.ts";
import { warningHeaders } from "./warnings.ts";

export const COMMON_HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

/** The header that carries a request's id, set on every answer before anything else. */
export const REQUEST_ID = "x-request-id";

/** Writes `body` as JSON with `status` and `headers`, indented for a reader with `indent`. */
export function json(
  response: ServerResponse,
  status: number,
  body: unknown,
  {
    type = "application/json",
    headers = {},
    indent,
  }: { type?: string; headers?: Readonly<Record<string, string>>; indent?: number } = {},
): void {
  const text = JSON.stringify(body, undefined, indent);
  response.writeHead(status, {
    ...COMMON_HEADERS,
    ...headers,
    "content-type": `${type}; charset=utf-8`,
    "content-length": Buffer.byteLength(text),
  });
  response.end(text);
}

/** Writes a rendered PDF, with the headers of its warnings and `headers`. */
export function pdf(
  response: ServerResponse,
  { pdf: bytes, warnings }: Rendered,
  headers: Readonly<Record<string, string>> = {},
): void {
  response.writeHead(200, {
    ...COMMON_HEADERS,
    ...warningHeaders(warnings),
    ...headers,
    "content-type": "application/pdf",
    "content-length": bytes.byteLength,
  });
  response.end(bytes);
}

/** Writes a problem with the request's id, and the headers it needs. */
export function answerProblem(
  response: ServerResponse,
  problem: Problem,
  headers: Readonly<Record<string, string>> = {},
): void {
  const requestId = String(response.getHeader(REQUEST_ID));
  json(
    response,
    problem.status,
    { ...problem, requestId },
    {
      type: "application/problem+json",
      headers,
    },
  );
}
