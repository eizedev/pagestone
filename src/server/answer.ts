// How the server writes an answer: JSON, a rendered PDF or a problem, marked not to be stored, since an answer
// belongs to the one request that asked for it. A problem carries the request's id, which handle
// (routes.ts) sets as X-Request-Id before anything else. routes.ts and the job routes
// (jobs/routes.ts) share it. A body goes out in pieces, so the server sees a slow caller take them
// and tells it from one that takes nothing (connections.ts).
import type { ServerResponse } from "node:http";
import { pipeline, Readable } from "node:stream";
import type { Problem } from "./problem.ts";
import type { Rendered } from "./render.ts";
import { warningHeaders } from "./warnings.ts";

export const COMMON_HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

/** The header that carries a request's id, set on every answer before anything else. */
export const REQUEST_ID = "x-request-id";

/** The most bytes of one write: a write counts as taken only once all of it is. */
const PIECE_BYTES = 64 * 1024;

/** `chunks` with each one over PIECE_BYTES cut into pieces, without a copy. */
async function* inPieces(chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>) {
  for await (const chunk of chunks) {
    for (let at = 0; at < chunk.byteLength; at += PIECE_BYTES) {
      yield chunk.subarray(at, at + PIECE_BYTES);
    }
  }
}

/**
 * Writes `body` after the headers and ends `response`. A caller that goes away ends the stream the
 * body comes from, such as a job's file, and its errors stop here.
 */
export function send(response: ServerResponse, body: string | Uint8Array | Readable): void {
  const source =
    body instanceof Readable
      ? body
      : Readable.from([typeof body === "string" ? Buffer.from(body) : body]);
  pipeline(source, inPieces, response, () => undefined);
}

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
  send(response, text);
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
  send(response, bytes);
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
