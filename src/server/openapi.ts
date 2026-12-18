// The OpenAPI document of the REST API, as GET /v1/openapi.json serves it: titled with the
// operator's name (branding), so an installation that removes the name Pagestone removes it here
// too (decisions 0002 and 0005). The render request is referred to by its schema's `$id` under the
// operator's schemaBaseUrl; the server serves those schemas with #39. A server with sign-in
// (auth.tokens) lists the token each operation needs, and the answers 401 and 403. The contract test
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
    scope: { type: "string", description: "For insufficient-scope: the scope the route needs." },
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
    "The body is not JSON in UTF-8, its multipart cannot be read, a part sent as text is not UTF-8, or the address holds a token: request-syntax.",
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

/** The answer of a request with a token in its address, on a route that reads no body. */
const TOKEN_IN_ADDRESS = problem(
  "The address holds a token (access_token): request-syntax. A token goes in the Authorization header.",
);

type Operation = { responses: object };
type Paths = Record<string, Record<string, Operation>>;

/** `paths` with every operation changed by `change`. */
function eachOperation(paths: Paths, change: (operation: Operation) => Operation): Paths {
  return Object.fromEntries(
    Object.entries(paths).map(([path, operations]) => [
      path,
      Object.fromEntries(
        Object.entries(operations).map(([method, operation]) => [method, change(operation)]),
      ),
    ]),
  );
}

/** The name of the token's security scheme. */
const BEARER = "bearer";

/** What an operation that needs the scope `render` adds on a server with sign-in. */
const SIGNED_IN = {
  security: [{ [BEARER]: ["render"] }],
  responses: {
    "401": problem(
      "No token, or an unknown or expired one: unauthenticated, with WWW-Authenticate.",
    ),
    "403": problem(
      "The token does not have the scope the route needs: insufficient-scope, with scope.",
    ),
  },
};

/**
 * The OpenAPI document for the operator's `branding`, and with the token on the routes that need
 * one when the server has sign-in. A path it does not list answers 404.
 */
export function openApiDocument(branding: Branding, signIn: boolean): object {
  const posts = postPaths(buildSchemas(branding.schemaBaseUrl)["request-1.json"].$id);
  return {
    openapi: "3.1.0",
    info: {
      title: branding.name,
      version: packageVersion(),
      description:
        "Turns a render request into a PDF. A path this document does not list answers 404 with the code not-found.",
    },
    paths: eachOperation(
      {
        ...(signIn
          ? eachOperation(posts, (operation) => ({
              ...operation,
              security: SIGNED_IN.security,
              responses: { ...operation.responses, ...SIGNED_IN.responses },
            }))
          : posts),
        ...GET_PATHS,
      },
      // every route answers a token in the address with 400, a method it does not take with 405
      (operation) => ({
        ...operation,
        responses: { "400": TOKEN_IN_ADDRESS, ...operation.responses, "405": WRONG_METHOD },
      }),
    ),
    components: {
      schemas: { Problem: PROBLEM },
      ...(signIn ? { securitySchemes: { [BEARER]: { type: "http", scheme: "bearer" } } } : {}),
    },
  };
}
