// The pieces the OpenAPI document (openapi.ts) uses again and again, shared with the routes that
// describe themselves beside their code (jobs/openapi.ts, schemas.ts): the Problem schema, an
// answer that is a problem or JSON, and the body of a render request with the problems of reading it.
import { JOB_STEPS, WARNINGS_SCHEMA } from "../engine/index.ts";
import { HEADER_ENTRIES } from "./warnings.ts";

/** A schema of the document, as the generated types need to know it: an object. */
type Schema = Readonly<Record<string, unknown>>;

/** An operation of the document: its answers, by status. */
export type Operation = { responses: object; [field: string]: unknown };

/** The operations of the document, by path and method. */
export type Paths = Record<string, Record<string, Operation>>;

/** The part `name` of a path, a text. */
export const inPath = (name: string) => ({
  name,
  in: "path",
  required: true,
  schema: { type: "string" },
});

/** An operation that takes no body. */
export const operation = (
  operationId: string,
  summary: string,
  parameters: readonly object[],
  responses: object,
): Operation => ({ operationId, summary, ...(parameters.length > 0 && { parameters }), responses });

/** The answer of every problem: Problem Details (RFC 9457) with the fields of `pagestone render --json`. */
export const PROBLEM: { readonly required: readonly string[]; readonly [field: string]: unknown } =
  {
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
      scope: { type: "string", description: "For insufficient-scope: the scope the route needs." },
      step: {
        enum: [...JOB_STEPS],
        description: "For job-timeout: the step that was running when the time ran out.",
      },
      warnings: {
        ...WARNINGS_SCHEMA,
        description: "For render-warnings: the warnings the render stopped on.",
      },
    },
  };

/** An answer that is a problem, with why it comes. */
export const problem = (description: string): Schema => ({
  description,
  content: { "application/problem+json": { schema: { $ref: "#/components/schemas/Problem" } } },
});

/** The Retry-After header: whole seconds, at least 1 (render-times.ts). */
export const RETRY_AFTER_SCHEMA = { type: "integer", minimum: 1 } as const;

/** A 429 problem: the server has no room or no time, and says when to come back. */
export const busyProblem = (description: string): Schema => ({
  ...problem(description),
  headers: {
    "Retry-After": {
      description: "Seconds until it is worth sending the request again.",
      required: true,
      schema: RETRY_AFTER_SCHEMA,
    },
  },
});

/** The answers every route that reads a request body can give. */
export const BODY_PROBLEMS: Readonly<Record<string, Schema>> = {
  "400": problem(
    "The body is not JSON in UTF-8, its multipart cannot be read, a part sent as text is not UTF-8, or the address holds a token: request-syntax.",
  ),
  "413": problem("The body is over limits.requestBytes: request-too-large."),
  "415": problem("The body is neither JSON nor multipart: request-media-type."),
  "422": problem("The request is not valid (request-invalid), or cannot be rendered as sent."),
  "500": problem("An unexpected error: internal-error. It names nothing of the request."),
};

/** The body of a route that takes a render request: JSON, or multipart with data sets as parts. */
export const requestBody = (schema: string): Schema => ({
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

/** A JSON answer of `schema`, described as `description`. */
export const jsonAnswer = (description: string, schema: object): Schema => ({
  description,
  content: { "application/json": { schema } },
});

/** A body of JSON that matches `schema`. */
export const jsonBody = (schema: object): Schema => ({
  required: true,
  content: { "application/json": { schema } },
});

/** The answer of a route that sends a PDF printed before. */
export const PDF = {
  description: "The PDF, finished and checked.",
  content: { "application/pdf": { schema: { type: "string", format: "binary" } } },
};

/** The headers of a PDF that prints with warnings (src/server/warnings.ts). */
const WARNING_HEADERS = {
  "Report-Warnings": {
    description: `When the report has warnings: an RFC 9651 List of the first ${String(HEADER_ENTRIES)} codes, each with its place as the parameter path.`,
    schema: { type: "string" },
  },
  "Report-Warnings-Count": {
    description: "When the report has warnings: how many, also past those Report-Warnings names.",
    schema: { type: "string" },
  },
};

/** The answer of a route that prints: the PDF, with the headers of its warnings. */
export const PDF_ANSWER = { ...PDF, headers: WARNING_HEADERS };
