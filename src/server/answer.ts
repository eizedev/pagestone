// How the server writes an answer: JSON or a problem, marked not to be stored, since an answer
// belongs to the one request that asked for it. routes.ts and the job routes (jobs/routes.ts) share it.
import type { ServerResponse } from "node:http";
import type { Problem } from "./problem.ts";

export const COMMON_HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

/** Writes `body` as JSON with `status` and `headers`. */
export function json(
  response: ServerResponse,
  status: number,
  body: unknown,
  {
    type = "application/json",
    headers = {},
  }: { type?: string; headers?: Record<string, string> } = {},
): void {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    ...COMMON_HEADERS,
    ...headers,
    "content-type": `${type}; charset=utf-8`,
    "content-length": Buffer.byteLength(text),
  });
  response.end(text);
}

/** Writes a problem, with the headers it needs. */
export function answerProblem(
  response: ServerResponse,
  problem: Problem,
  headers: Readonly<Record<string, string>> = {},
): void {
  json(response, problem.status, problem, { type: "application/problem+json", headers });
}
