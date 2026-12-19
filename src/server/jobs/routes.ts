// The routes of the jobs (docs/reference/rest-api.md#jobs): create one, ask for its status, fetch
// its PDF, and cancel or remove it. Every route of a job answers 404 for a job that is not the
// caller's, the same as for one that does not exist, so an id tells nobody else anything.
import type { ServerResponse } from "node:http";
import { pipeline } from "node:stream";
import { COMMON_HEADERS, json } from "../answer.ts";
import { publicPathOf } from "../auth/resource.ts";
import { readSent } from "../body.ts";
import type { Handler, Route, Routes } from "../routes.ts";
import { webhookOf } from "../webhooks/target.ts";
import type { JobRecord, StoredResult } from "./store.ts";

/** How long a caller waits before it asks again for a job that has not finished, in seconds. */
const POLL_SECONDS = "2";

/** The status of a job as a caller sees it: no owner, times as ISO 8601, no webhook address. */
export function statusOf(record: JobRecord): object {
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
    ...(record.warnings === undefined ? {} : { warnings: record.warnings }),
    ...(record.problem === undefined ? {} : { problem: record.problem }),
    ...(record.webhook === undefined ? {} : { webhook: webhookStatusOf(record.webhook) }),
  };
}

/** A job's webhook as its caller sees it: everything but the address, which the caller knows. */
function webhookStatusOf(webhook: NonNullable<JobRecord["webhook"]>): object {
  const { endpointId, state, attempts, reason } = webhook;
  return { endpointId, state, attempts, ...(reason === undefined ? {} : { reason }) };
}

/** Writes the status of `record`, with Retry-After while it has not finished. */
function answerStatus(response: ServerResponse, status: number, record: JobRecord, headers = {}) {
  const waiting = record.state === "queued" || record.state === "running";
  json(response, status, statusOf(record), {
    headers: { ...headers, ...(waiting ? { "retry-after": POLL_SECONDS } : {}) },
  });
}

const create: Handler = async (message, response, routes: Routes, { said }) => {
  // a wrong webhook, and a job past a limit, are refused before the body is read
  const webhook = webhookOf(message, routes.settings.webhooks);
  const owner = routes.ownerOf(said);
  const received = await routes.jobs.admit(owner);
  const record = await readSent(message, routes.settings.requestBytes)
    .then((sent) => routes.jobs.create(owner, sent, webhook))
    .finally(received);
  said.jobId = record.id;
  const path = publicPathOf(routes.settings.server);
  answerStatus(response, 202, record, { location: `${path}/v1/jobs/${record.id}` });
};

const status: Handler = async (_message, response, routes, { id, said }) => {
  const record = await routes.jobs.get(routes.ownerOf(said), id);
  said.jobId = record.id;
  answerStatus(response, 200, record);
};

/** Writes a job's PDF. */
function answerPdf(
  response: ServerResponse,
  { stream, bytes }: StoredResult,
  headers: Record<string, string> = {},
): void {
  response.writeHead(200, {
    ...COMMON_HEADERS,
    "content-type": "application/pdf",
    "content-length": bytes,
    ...headers,
  });
  // pipeline closes the file when the caller goes away mid-download, too
  pipeline(stream, response, () => undefined);
}

const result: Handler = async (_message, response, routes, { id, said }) => {
  const owner = routes.ownerOf(said);
  said.jobId = (await routes.jobs.get(owner, id)).id;
  answerPdf(response, await routes.jobs.result(owner, id));
};

/** A PDF by its download key, without a token: the key is the permission (downloads.ts). */
const download: Handler = async (_message, response, routes, { id: key, said }) => {
  const { id, result: stored } = await routes.jobs.download(key);
  said.jobId = id;
  // the browser shows it, and saves it under the name the tool result gave
  answerPdf(response, stored, { "content-disposition": `inline; filename="report-${id}.pdf"` });
};

const cancel: Handler = async (_message, response, routes, { id, said }) => {
  const owner = routes.ownerOf(said);
  said.jobId = (await routes.jobs.get(owner, id)).id;
  await routes.jobs.cancel(owner, id);
  response.writeHead(204, COMMON_HEADERS);
  response.end();
};

/**
 * A job's id in a path: any one segment, so an id that names no job gets job-not-found, the
 * answer of a job that does not exist, not not-found, the answer of a route that does not.
 */
const ID = "([^/]+)";

/**
 * The routes of the jobs: the pattern of each path, whose first group is the id, and the path as
 * the OpenAPI document and the log name it.
 */
export const JOB_ROUTES: readonly { pattern: RegExp; path: string; route: Route }[] = [
  {
    pattern: /^\/v1\/jobs()$/,
    path: "/v1/jobs",
    route: { scope: "render", methods: { POST: create } },
  },
  {
    pattern: new RegExp(`^/v1/jobs/${ID}$`),
    path: "/v1/jobs/{id}",
    route: { scope: "render", methods: { GET: status, DELETE: cancel } },
  },
  {
    pattern: new RegExp(`^/v1/downloads/${ID}$`),
    path: "/v1/downloads/{key}",
    route: { scope: "open", methods: { GET: download } },
  },
  {
    pattern: new RegExp(`^/v1/jobs/${ID}/result$`),
    path: "/v1/jobs/{id}/result",
    route: { scope: "render", methods: { GET: result } },
  },
];
