// The OpenAPI document of the REST API, as GET /v1/openapi.json serves it: titled with the
// operator's name (branding), so an installation that removes the name Pagestone removes it here
// too (decisions 0002 and 0005). The render request is referred to by its schema's `$id` under the
// operator's schemaBaseUrl; the server serves the schemas itself under /v1/schemas/ (schemas.ts),
// and an operator who wants `$id` to point there sets the base to that address. The contract test
// (test/server/contract.test.ts) checks every answer of the server against this document.
import { buildSchemas, packageVersion, type Branding } from "../engine/index.ts";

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

/** An answer that is a problem, with why it comes. */
const problem = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: { $ref: "#/components/schemas/Problem" } } },
});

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

/** A JSON answer of `schema`, described as `description`. */
const jsonAnswer = (description: string, schema: object) => ({
  description,
  content: { "application/json": { schema } },
});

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

/** The answer 304: the caller's copy, named by its If-None-Match, is still current. */
const NOT_MODIFIED = {
  description: "The copy the caller holds, named by If-None-Match, is current. No body.",
};

/**
 * The routes of the JSON Schemas (#39), each file by its name in `files`. A file is served with
 * an ETag and `Cache-Control: no-cache`.
 */
function schemaPaths(files: readonly string[]) {
  return {
    "/v1/schemas/": {
      get: {
        operationId: "schemas",
        summary: "The JSON Schemas this server serves, each with its file name and $id.",
        responses: {
          "200": jsonAnswer("The schema files.", {
            type: "object",
            required: ["schemas"],
            properties: {
              schemas: {
                type: "array",
                items: {
                  type: "object",
                  required: ["file", "$id"],
                  properties: { file: { type: "string" }, $id: { type: "string", format: "uri" } },
                },
              },
            },
          }),
          "304": NOT_MODIFIED,
        },
      },
    },
    "/v1/schemas/{file}": {
      get: {
        operationId: "schema",
        summary:
          "One JSON Schema, as the docs site publishes it, with its $id under the operator's schema base URL.",
        parameters: [
          { name: "file", in: "path", required: true, schema: { type: "string", enum: files } },
        ],
        responses: {
          "200": {
            description: "The schema.",
            content: { "application/schema+json": { schema: { type: "object" } } },
          },
          "304": NOT_MODIFIED,
          "404": problem("There is no schema of this name: not-found."),
        },
      },
    },
  };
}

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

/** `paths` with the answer 405 added to the one operation of each. */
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

/** The OpenAPI document for the operator's `branding`. A path it does not list answers 404. */
export function openApiDocument(branding: Branding): object {
  const schemas = buildSchemas(branding.schemaBaseUrl);
  return {
    openapi: "3.1.0",
    info: {
      title: branding.name,
      version: packageVersion(),
      description:
        "Turns a render request into a PDF. A path this document does not list answers 404 with the code not-found.",
    },
    paths: withWrongMethod({
      ...postPaths(schemas["request-1.json"].$id),
      ...GET_PATHS,
      ...schemaPaths(Object.keys(schemas)),
    }),
    components: { schemas: { Problem: PROBLEM } },
  };
}
