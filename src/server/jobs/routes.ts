// The routes of the jobs (docs/reference/rest-api.md#jobs): create one, ask for its status, fetch
// its PDF, and cancel or remove it. Every route of a job answers 404 for a job that is not the
// caller's, the same as for one that does not exist, so an id tells nobody else anything.
import type { ServerResponse } from "node:http";
import { pipeline } from "node:stream";
import { COMMON_HEADERS, json } from "../answer.ts";
import { readSent } from "../body.ts";
import type { Handler, Routes } from "../routes.ts";
import type { JobRecord } from "./store.ts";

/** How long a caller waits before it asks again for a job that has not finished, in seconds. */
const POLL_SECONDS = "2";

/** The status of a job as a caller sees it: no owner, times as ISO 8601. */
function statusOf(record: JobRecord): object {
  const times = ["createdAt", "startedAt", "finishedAt", "expiresAt"] as const;
  return {
    id: record.id,
    state: record.state,
    ...Object.fromEntries(
      times.flatMap((name) => {
        const ms = record[name];
        return ms === undefined ? [] : [[name, new Date(ms).toISOString()]];
      }),
    ),
    ...(record.bytes === undefined ? {} : { result: { bytes: record.bytes } }),
    ...(record.problem === undefined ? {} : { problem: record.problem }),
  };
}

/** Writes the status of `record`, with Retry-After while it has not finished. */
function answerStatus(response: ServerResponse, status: number, record: JobRecord, headers = {}) {
  const waiting = record.state === "queued" || record.state === "running";
  json(response, status, statusOf(record), {
    headers: { ...headers, ...(waiting ? { "retry-after": POLL_SECONDS } : {}) },
  });
}

const create: Handler = async (message, response, routes: Routes) => {
  const sent = await readSent(message, routes.settings.requestBytes);
  const record = await routes.jobs.create(routes.ownerOf(message), sent);
  answerStatus(response, 202, record, { location: `/v1/jobs/${record.id}` });
};

const status: Handler = async (message, response, routes, id) => {
  answerStatus(response, 200, await routes.jobs.get(routes.ownerOf(message), id));
};

const result: Handler = async (message, response, routes, id) => {
  const { stream, bytes } = await routes.jobs.result(routes.ownerOf(message), id);
  response.writeHead(200, {
    ...COMMON_HEADERS,
    "content-type": "application/pdf",
    "content-length": bytes,
  });
  // pipeline closes the file when the caller goes away mid-download, too
  pipeline(stream, response, () => undefined);
};

const cancel: Handler = async (message, response, routes, id) => {
  await routes.jobs.cancel(routes.ownerOf(message), id);
  response.writeHead(204, COMMON_HEADERS);
  response.end();
};

/**
 * A job's id in a path: any one segment, so an id that names no job gets job-not-found, the
 * answer of a job that does not exist, not not-found, the answer of a route that does not.
 */
const ID = "([^/]+)";

/** The routes of the jobs, each with the pattern of its path; the id is the first group. */
export const JOB_ROUTES = [
  { pattern: /^\/v1\/jobs()$/, route: { POST: create } },
  { pattern: new RegExp(`^/v1/jobs/${ID}$`), route: { GET: status, DELETE: cancel } },
  { pattern: new RegExp(`^/v1/jobs/${ID}/result$`), route: { GET: result } },
] as const;
