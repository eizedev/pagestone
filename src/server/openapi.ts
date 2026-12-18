// The OpenAPI document of the REST API, as GET /v1/openapi.json serves it: titled with the
// operator's name (branding), so an installation that removes the name Pagestone removes it here
// too (decisions 0002 and 0005). The render request is referred to by its schema's `$id` under the
// operator's schemaBaseUrl; the server serves the schemas itself under /v1/schemas/ (schemas.ts),
// and an operator who wants `$id` to point there sets the base to that address. The contract test
// (test/server/contract.test.ts) checks every answer of the server against this document.
import { buildSchemas, packageVersion, type Branding } from "../engine/index.ts";
import { jsonAnswer, problem } from "./openapi-answers.ts";
import { DOCS_PATHS } from "./docs.ts";
import { schemaPaths } from "./schemas.ts";

/** The answer of every problem: Problem Details (RFC 9457) with the fields of `pagestone render --json`. */
const PROBLEM = {
  type: "object",
  // every field the server may send, and no other: a field that leaks into an answer fails the
  // contract test
  additionalProperties: false,
  required: ["type", "title", "status", "code", "detail", "requestId"],
  properties: {
    type: { const: "about:blank" },
    title: { type: "string" },
    status: { type: "integer", minimum: 400, maximum: 599 },
    code: {
      type: "string",
      description: "What a caller matches on; the same on every installation.",
    },
    detail: { type: "string" },
    path: { type: "string", description: "Where in the request, as a JSON Pointer." },
    requestId: {
      type: "string",
      description:
        "The request's id: the same as the answer's X-Request-Id header and the server's log line.",
    },
    hint: { type: "string" },
    docs: { type: "string", format: "uri" },
    errors: {
      type: "array",
      description: "For request-invalid: every error validation found.",
      items: {
        type: "object",
        required: ["path", "schemaPath", "code", "message", "hint"],
        properties: {
          path: { type: "string" },
          schemaPath: { type: "string" },
          code: { type: "string" },
          message: { type: "string" },
          hint: { type: "string" },
        },
      },
    },
    budget: {
      type: "object",
      description: "For report-too-large: the limit of the print budget the report is over.",
      required: ["setting", "limit", "counted"],
      properties: {
        setting: { type: "string" },
        limit: { type: "integer" },
        counted: { type: "integer" },
      },
    },
    issues: {
      type: "array",
      description: "For block-view: every issue of the pivot's view.",
      items: {
        type: "object",
        required: ["code", "path"],
        properties: { code: { type: "string" }, path: { type: "string" } },
      },
    },
  },
} as const;

/** The answers every route that reads a request body can give. */
const BODY_PROBLEMS = {
  "400": problem(
    "The body is not JSON in UTF-8, its multipart cannot be read, or a part sent as text is not UTF-8: request-syntax.",
  ),
  "413": problem("The body is over limits.requestBytes: request-too-large."),
  "415": problem("The body is neither JSON nor multipart: request-media-type."),
  "422": problem("The request is not valid (request-invalid), or cannot be rendered as sent."),
  "500": problem("An unexpected error: internal. It names nothing of the request."),
};

/** The body of a route that takes a render request: JSON, or multipart with data sets as parts. */
const requestBody = (schema: string) => ({
  required: true,
  content: {
    "application/json": { schema: { $ref: schema } },
    "multipart/form-data": {
      schema: {
        type: "object",
        required: ["request"],
        properties: { request: { $ref: schema } },
        additionalProperties: { type: "string", format: "binary" },
        description:
          "The render request in the part request; the content of each data set without content in a part of its name.",
      },
      encoding: { request: { contentType: "application/json" } },
    },
  },
});

/** A status answer of a health route. */
const STATUS = {
  type: "object",
  required: ["status"],
  properties: { status: { type: "string" } },
} as const;

/** The routes without a request body: the document itself and the two health routes. */
const GET_PATHS = {
  "/v1/openapi.json": {
    get: {
      operationId: "openapi",
      summary: "This document.",
      responses: { "200": jsonAnswer("The OpenAPI document.", { type: "object" }) },
    },
  },
  "/healthz": {
    get: {
      operationId: "health",
      summary: "Whether the process answers. It starts no browser.",
      responses: { "200": jsonAnswer("The process answers.", STATUS) },
    },
  },
  "/readyz": {
    get: {
      operationId: "ready",
      summary:
        "Whether the server takes renders: its browser started, and it is not shutting down.",
      responses: {
        "200": jsonAnswer("The server takes renders.", STATUS),
        "503": problem(
          "The server does not take renders: its browser has not started, or it shuts down. not-ready.",
        ),
      },
    },
  },
};

/** The status of a job, as every route of a job answers with it. */
const JOB = {
  type: "object",
  additionalProperties: false,
  required: ["id", "state", "createdAt"],
  properties: {
    id: { type: "string", description: "128 random bits, base64url: the only way to the job." },
    state: { enum: ["queued", "running", "succeeded", "failed", "cancelled"] },
    createdAt: { type: "string", format: "date-time" },
    startedAt: { type: "string", format: "date-time" },
    finishedAt: { type: "string", format: "date-time" },
    expiresAt: {
      type: "string",
      format: "date-time",
      description: "When the finished job and its PDF are removed: jobs.ttlMs after its end.",
    },
    result: {
      type: "object",
      required: ["bytes"],
      properties: { bytes: { type: "integer", minimum: 1 } },
    },
    problem: {
      ...PROBLEM,
      description:
        "Why the job failed: the problem /v1/render would have answered with, without a requestId, as no request ran it.",
      required: PROBLEM.required.filter((field) => field !== "requestId"),
    },
  },
} as const;

/** A status answer of a job. */
const jobAnswer = (description: string) => ({
  description,
  headers: {
    "Retry-After": {
      description: "While the job waits or runs: seconds until it is worth asking again.",
      schema: { type: "string" },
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
const jobPaths = (schema: string) => ({
  "/v1/jobs": {
    post: {
      operationId: "createJob",
      summary: "Check a request and render it as a job, without waiting for the PDF.",
      requestBody: requestBody(schema),
      responses: {
        "202": {
          ...jobAnswer("The job is created and waits for its turn."),
          headers: {
            ...jobAnswer("").headers,
            Location: { description: "The job's status route.", schema: { type: "string" } },
          },
        },
        ...BODY_PROBLEMS,
        "503": problem("The server is stopping: stopping."),
        "429": problem(
          "A limit of the jobs is reached (jobs.maxQueued, jobs.maxStoredBytes, jobs.maxPerOwner): server-busy, with Retry-After.",
        ),
      },
    },
  },

  ...JOB_PATHS,
});

/** The routes that take a render request, which refers to its schema at `schema`. */
function postPaths(schema: string) {
  return {
    "/v1/render": {
      post: {
        operationId: "render",
        summary: "Render a request to a PDF and wait for it.",
        requestBody: requestBody(schema),
        responses: {
          "200": {
            description: "The PDF, finished and checked.",
            content: { "application/pdf": { schema: { type: "string", format: "binary" } } },
          },
          ...BODY_PROBLEMS,
          "503": problem("The print engine failed on its own; try again later."),
        },
      },
    },
    "/v1/validate": {
      post: {
        operationId: "validate",
        summary: "Check a request against the schemas without rendering it.",
        requestBody: requestBody(schema),
        responses: {
          "200": jsonAnswer("The request is valid.", {
            type: "object",
            required: ["valid"],
            properties: { valid: { const: true } },
          }),
          ...BODY_PROBLEMS,
        },
      },
    },
  };
}

/** The answer of a route asked with a method it does not take. */
const WRONG_METHOD = problem("The route takes another method: method-not-allowed, with Allow.");

/** `paths` with the answer 405 added to each operation. */
function withWrongMethod(paths: Record<string, Record<string, { responses: object }>>) {
  return Object.fromEntries(
    Object.entries(paths).map(([path, operations]) => [
      path,
      Object.fromEntries(
        Object.entries(operations).map(([method, operation]) => [
          method,
          { ...operation, responses: { ...operation.responses, "405": WRONG_METHOD } },
        ]),
      ),
    ]),
  );
}

/**
 * The OpenAPI document for the operator's `branding`, with the routes of the docs where they are
 * served. A path it does not list answers 404.
 */
export function openApiDocument(branding: Branding, { docs = false } = {}): object {
  const schemas = buildSchemas(branding.schemaBaseUrl);
  const schema = schemas["request-1.json"].$id;
  return {
    openapi: "3.1.0",
    info: {
      title: branding.name,
      version: packageVersion(),
      description:
        "Turns a render request into a PDF. A path this document does not list answers 404 with the code not-found.",
    },
    paths: withWrongMethod({
      ...postPaths(schema),
      ...jobPaths(schema),
      ...GET_PATHS,
      ...schemaPaths(Object.keys(schemas)),
      ...(docs ? DOCS_PATHS : {}),
    }),
    components: { schemas: { Problem: PROBLEM, Job: JOB } },
  };
}
