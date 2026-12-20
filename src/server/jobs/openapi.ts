// The OpenAPI document's part for the jobs (docs/reference/rest-api.md#jobs), as jobs/routes.ts
// answers them: create one, its status, its PDF, and cancel or remove it; and the public keys of
// their webhooks (docs/reference/webhooks.md).
import { JOB_STATES, WARNINGS_SCHEMA } from "../../engine/index.ts";
import {
  BODY_PROBLEMS,
  busyProblem,
  problem,
  PROBLEM,
  requestBody,
  RETRY_AFTER_SCHEMA,
  type Paths,
} from "../openapi-answers.ts";

/** The status of a job, as every route of a job answers with it. */
export const JOB: object = {
  type: "object",
  additionalProperties: false,
  required: ["id", "state", "createdAt"],
  properties: {
    id: { type: "string", description: "128 random bits, base64url: the only way to the job." },
    state: { enum: JOB_STATES },
    createdAt: { type: "string", format: "date-time" },
    startedAt: { type: "string", format: "date-time" },
    finishedAt: { type: "string", format: "date-time" },
    expiresAt: {
      type: "string",
      format: "date-time",
      description:
        "When the finished job and its PDF are removed: jobs.ttlMs after its end, at most an hour for a linked PDF of the MCP tool render_report.",
    },
    result: {
      type: "object",
      required: ["bytes"],
      properties: { bytes: { type: "integer", minimum: 1 } },
    },
    warnings: { ...WARNINGS_SCHEMA, description: "The warnings of a job that printed with them." },
    problem: {
      ...PROBLEM,
      description:
        "Why the job failed: the problem /v1/render would have answered with, without a requestId, as no request ran it, or jobs-store-full when its PDF was not kept.",
      required: PROBLEM.required.filter((field) => field !== "requestId"),
    },
    webhook: {
      type: "object",
      additionalProperties: false,
      required: ["endpointId", "state", "attempts"],
      description: "The delivery of the webhook the caller gave in Webhook-Url.",
      properties: {
        endpointId: {
          type: "string",
          description: "What a receiver verifies the signature with, beside the public key.",
        },
        state: { enum: ["pending", "delivered", "failed", "skipped"] },
        attempts: { type: "integer", minimum: 0, maximum: 5 },
        reason: {
          type: "string",
          description: "Why the last attempt did not deliver it; never the receiver's answer.",
        },
      },
    },
  },
};

/** A status answer of a job. */
const jobAnswer = (description: string) => ({
  description,
  headers: {
    "Retry-After": {
      description: "While the job waits or runs: seconds until it is worth asking again.",
      schema: RETRY_AFTER_SCHEMA,
    },
  },
  content: { "application/json": { schema: { $ref: "#/components/schemas/Job" } } },
});

/** The answer to a job that does not exist, has expired or is another caller's. */
const NO_JOB = problem("No such job of the caller: job-not-found. Also after it expired.");

/** The id of a job in the path, as POST /v1/jobs answered it. */
const ID_PARAMETER = { name: "id", in: "path", required: true, schema: { type: "string" } };

/** The routes of a job that exists, by its id in the path. */
const JOB_PATHS = {
  "/v1/jobs/{id}": {
    get: {
      operationId: "getJob",
      parameters: [ID_PARAMETER],
      summary: "The status of a job.",
      responses: { "200": jobAnswer("The job's status."), "404": NO_JOB },
    },
    delete: {
      operationId: "deleteJob",
      parameters: [ID_PARAMETER],
      summary:
        "Cancel a job that waits or runs (it shows cancelled once its render has stopped), or remove a finished one with its PDF.",
      responses: { "204": { description: "Cancelled or removed." }, "404": NO_JOB },
    },
  },
  "/v1/jobs/{id}/result": {
    get: {
      operationId: "getJobResult",
      parameters: [ID_PARAMETER],
      summary: "The PDF of a job that succeeded. Fetching it neither keeps nor removes it.",
      responses: {
        "200": {
          description: "The PDF, finished and checked.",
          content: { "application/pdf": { schema: { type: "string", format: "binary" } } },
        },
        "404": NO_JOB,
        "409": problem(
          "The job has no PDF: job-not-finished while it waits or runs, job-no-result once it failed or was cancelled.",
        ),
      },
    },
  },
};

/** The routes of the jobs; a new job takes a render request, which refers to its schema at `schema`. */
export const jobPaths = (schema: string): Paths => ({
  "/v1/jobs": {
    post: {
      operationId: "createJob",
      summary:
        "Check a request against the schemas and render it as a job, without waiting for the PDF.",
      parameters: [
        {
          name: "Webhook-Url",
          in: "header",
          required: false,
          description:
            "An https address that gets one signed POST when the job succeeds or fails, where the operator has switched webhooks on. It names no port but 443 unless the operator lists the webhook hosts.",
          schema: { type: "string", format: "uri", maxLength: 2048 },
        },
      ],
      requestBody: requestBody(schema),
      responses: {
        "202": {
          ...jobAnswer("The job is created and waits for its turn."),
          headers: {
            ...jobAnswer("").headers,
            Location: {
              description: "The job's status route, after the path of server.publicUrl.",
              schema: { type: "string" },
            },
          },
        },
        ...BODY_PROBLEMS,
        "422": problem(
          "The request does not match the schemas (request-invalid), or its webhook is refused: webhooks-off, webhook-invalid, webhook-host-not-allowed. What else /v1/render would refuse (data, blocks, template, limits) shows when the job runs: the job ends failed with that problem.",
        ),
        "503": problem(
          "The server is stopping (server-stopping), or the request cannot be kept in jobs.dir, such as on a full disk: jobs-store-full.",
        ),
        "429": busyProblem(
          "A limit of the jobs is reached (jobs.maxQueued, jobs.maxStoredBytes, jobs.maxPerOwner), or the server reads as many job requests as it renders and lets wait: server-busy, with Retry-After, before the body is read.",
        ),
      },
    },
  },

  ...JOB_PATHS,
});

/** The route of the webhooks' public keys, listed where webhooks are on. */
export const WEBHOOK_KEY_PATHS: Paths = {
  "/v1/webhook-keys": {
    get: {
      operationId: "getWebhookKeys",
      summary: "The public keys that verify the webhooks, newest first, as whpk_ and base64.",
      responses: {
        "200": {
          description: "The keys.",
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["keys"],
                properties: { keys: { type: "array", items: { type: "string" } } },
              },
            },
          },
        },
      },
    },
  },
};

/** A header of the webhook message that Standard Webhooks names (webhooks/webhooks.ts). */
const signed = (description: string) => ({
  in: "header",
  required: true,
  description,
  schema: { type: "string" },
});

/**
 * The message a job's webhook sends when the job ends (docs/reference/webhooks.md#the-message),
 * for the document's `webhooks` where webhooks are on.
 */
export const WEBHOOKS: Paths = {
  jobFinished: {
    post: {
      operationId: "jobFinished",
      summary:
        "A job with a Webhook-Url succeeded or failed; verify the message before trusting it.",
      description:
        "Verify it with a Standard Webhooks library, the keys of GET /v1/webhook-keys and the job's endpointId.",
      parameters: [
        { name: "webhook-id", ...signed("The message's id; a retry sends the same one.") },
        { name: "webhook-timestamp", ...signed("When it was signed, in seconds since 1970.") },
        {
          name: "webhook-signature",
          ...signed("One Ed25519 signature per key, as v2a,<base64>, separated by spaces."),
        },
      ],
      requestBody: {
        required: true,
        content: {
          "application/json": {
            schema: {
              type: "object",
              required: ["type", "timestamp", "data"],
              properties: {
                type: { type: "string", enum: ["job.succeeded", "job.failed"] },
                timestamp: {
                  type: "string",
                  format: "date-time",
                  description: "When the job finished.",
                },
                data: {
                  type: "object",
                  required: ["id", "state", "status"],
                  properties: {
                    id: { type: "string" },
                    state: { type: "string", enum: ["succeeded", "failed"] },
                    status: { type: "string", description: "The job's status address." },
                    warnings: WARNINGS_SCHEMA,
                  },
                },
              },
            },
          },
        },
      },
      responses: {
        "2XX": { description: "Delivers the message." },
        "429": { description: "Tried again later, as a 5xx, a timeout or a network error is." },
        "5XX": { description: "Tried again later, a limited number of times." },
        default: { description: "Any other answer, a redirect included, ends the delivery." },
      },
    },
  },
};
