// The OpenAPI document of the REST API, as GET /v1/openapi.json serves it: titled with the
// operator's name (branding), so an installation that removes the name Pagestone removes it here
// too (decisions 0002 and 0005). The render request is referred to by its schema's `$id` under the
// operator's schemaBaseUrl; the server serves the schemas itself under /v1/schemas/ (schemas.ts),
// and an operator who wants `$id` to point there sets the base to that address. A server with
// sign-in (auth.tokens) lists the token each operation needs, and the answers 401 and 403. The
// jobs' part is in jobs/openapi.ts, the pieces all parts use in openapi-answers.ts. The contract
// test (test/server/contract.test.ts) checks every answer of the server against this document.
import {
  buildSchemas,
  packageVersion,
  REPORT_LIST_SCHEMA,
  TEMPLATE_LIST_SCHEMA,
  TEMPLATE_LIST_SCOPES,
  WARNINGS_SCHEMA,
  type Branding,
} from "../engine/index.ts";
import { JOB, jobPaths, WEBHOOK_KEY_PATHS, WEBHOOKS } from "./jobs/openapi.ts";
import {
  BODY_PROBLEMS,
  busyProblem,
  jsonAnswer,
  operation,
  problem,
  PROBLEM,
  requestBody,
  RETRY_AFTER_SCHEMA,
  type Operation,
  type Paths,
  PDF_ANSWER,
} from "./openapi-answers.ts";
import { DOCS_PATHS } from "./docs.ts";
import { EXAMPLE_PATHS } from "./examples.ts";
import { PROBES } from "./readiness.ts";
import { endpointScopes } from "../mcp/index.ts";
import { MCP_PATH } from "./auth/resource.ts";
import { MCP_PATHS, openMcpPaths } from "./mcp/openapi.ts";
import { uploadPaths } from "./reports/openapi.ts";
import { uploadScopes } from "./reports/routes.ts";
import { schemaPaths } from "./schemas.ts";

/** A status answer of a health route. */
const STATUS = {
  type: "object",
  required: ["status"],
  properties: { status: { type: "string" } },
} as const;

/** The routes without a request body: the document itself and the two health routes. */
const GET_PATHS = {
  "/v1/openapi.json": {
    get: operation("openapi", "This document.", [], {
      "200": jsonAnswer("The OpenAPI document.", { type: "object" }),
    }),
  },
  "/healthz": {
    get: operation("health", "Whether the process answers. It starts no browser.", [], {
      "200": jsonAnswer("The process answers.", STATUS),
    }),
  },
  "/readyz": {
    get: operation(
      "ready",
      "Whether the server takes renders: its browser started, it is not shutting down, and with issuers but no static token the keys of at least one issuer are read.",
      [],
      {
        "200": jsonAnswer("The server takes renders.", {
          ...STATUS,
          properties: {
            ...STATUS.properties,
            issuersNotLoaded: {
              type: "integer",
              minimum: 1,
              description:
                "How many OpenID Connect issuers' keys have not been read yet; the log names them.",
            },
          },
        }),
        "503": problem(
          "The server does not take renders: its browser has not started or has work that ran past its time limit, it shuts down, or no issuer's keys have been read yet. not-ready.",
        ),
      },
    ),
  },
};

/** Why a render or a check gets 429. */
const BUSY_REASON =
  "No room in the wait list, the render routes hold as many requests as the server renders and lets wait, or the request could not finish within limits.jobTimeoutMs: server-busy, with Retry-After";

/** The answer of a check the server has no room or no time for. */
const BUSY = busyProblem(`${BUSY_REASON}.`);

/** The answer of a render the server has no room or no time for, with the way to a job. */
const BUSY_RENDER = busyProblem(`${BUSY_REASON}, and a hint to send it to /v1/jobs.`);

/** The routes that take a render request, which refers to its schema at `schema`. */
function postPaths(schema: string) {
  return {
    "/v1/render": {
      post: {
        operationId: "render",
        summary: "Render a request to a PDF and wait for it.",
        requestBody: requestBody(schema),
        responses: {
          "200": PDF_ANSWER,
          ...BODY_PROBLEMS,
          "429": BUSY_RENDER,
          "503": problem("The print engine failed on its own; try again later."),
        },
      },
    },
    "/v1/validate": {
      post: {
        operationId: "validate",
        summary:
          "Check a request against the schemas, then read its data and render its blocks as a render does, without printing.",
        requestBody: requestBody(schema),
        responses: {
          "200": jsonAnswer("The request is valid.", {
            type: "object",
            required: ["valid"],
            properties: {
              valid: { const: true },
              warnings: {
                ...WARNINGS_SCHEMA,
                description: "The report's warnings, when it has any.",
              },
            },
          }),
          ...BODY_PROBLEMS,
          "429": BUSY,
        },
      },
    },
  };
}

/** The list of the reports a request may name. */
const REPORT_PATHS = {
  "/v1/reports": {
    get: operation(
      "listReports",
      "The reports on the server a render request may name as its report, each with its values and data sets. Empty without any.",
      [],
      { "200": jsonAnswer("The reports, by name.", REPORT_LIST_SCHEMA) },
    ),
  },
};

/** The list of the templates a request may name. */
const TEMPLATES_PATH = "/v1/templates";
const TEMPLATE_PATHS = {
  [TEMPLATES_PATH]: {
    get: operation(
      "listTemplates",
      "The templates a render request may name: the built-in ones and the operator's own.",
      [],
      { "200": jsonAnswer("The templates.", TEMPLATE_LIST_SCHEMA) },
    ),
  },
};

/** The answer of a route asked with a method it does not take. */
const WRONG_METHOD = problem("The route takes another method: method-not-allowed, with Allow.");

/** The answer of a request with a token in its address, on a route that reads no body. */
const TOKEN_IN_ADDRESS = problem(
  "The address holds a token (access_token): request-syntax. A token goes in the Authorization header.",
);

/** `paths` with every operation changed by `change`, which is told the operation's path. */
function eachOperation(
  paths: Paths,
  change: (operation: Operation, path: string, method: string) => Operation,
): Paths {
  return Object.fromEntries(
    Object.entries(paths).map(([path, operations]) => [
      path,
      Object.fromEntries(
        Object.entries(operations).map(([method, operation]) => [
          method,
          change(operation, path, method),
        ]),
      ),
    ]),
  );
}

/** Why every route but the probes answers 403, besides its own reasons (guard.ts). */
const HEADERS_REFUSED =
  "The Host names no address of the server, or a browser page sent the request: host-refused, origin-refused.";

/** `responses` with the problem of `status`, for `reason` beside its own if it has one. */
function withReason(responses: object, status: string, reason: string) {
  const own = (responses as Record<string, { description?: string } | undefined>)[status];
  const description = own?.description === undefined ? reason : `${own.description} Or: ${reason}`;
  return { ...responses, [status]: problem(description) };
}

/** The answers of an operation on `path`, with the 403 of the Host and Origin checks added. */
const withGuard = (responses: object, path: string): object =>
  PROBES.has(path) ? responses : withReason(responses, "403", HEADERS_REFUSED);

/** The header of every answer (routes.ts), the id its log line and a problem's requestId give. */
const REQUEST_ID_HEADER = {
  description: "The request's id, as the server's log line and a problem's requestId give it.",
  required: true,
  schema: { type: "string" },
};

/**
 * The operation on `path` with what every route answers: a token in the address with 400, a method
 * it does not take with 405, and, but on the probes, a foreign Host or an Origin with 403; every
 * answer with its X-Request-Id.
 */
function withCommonAnswers(operation: Operation, path: string): Operation {
  const responses = {
    "400": TOKEN_IN_ADDRESS,
    ...withGuard(operation.responses, path),
    "405": WRONG_METHOD,
  } as Record<string, { headers?: object }>;
  return {
    ...operation,
    responses: Object.fromEntries(
      Object.entries(responses).map(([status, answer]) => [
        status,
        { ...answer, headers: { "X-Request-Id": REQUEST_ID_HEADER, ...answer.headers } },
      ]),
    ),
  };
}

/** The name of the token's security scheme. */
const BEARER = "bearer";

/** The token an operation needs: one with any of `scopes`. */
const tokenWith = (scopes: readonly string[]) => scopes.map((scope) => ({ [BEARER]: [scope] }));

/** Why a route with a scope answers 403, besides its own reasons. */
const NO_SCOPE =
  "The token does not have the scope the route needs: insufficient-scope, with scope.";

/** The scopes that open an operation, on a server that takes `uploads` or not. */
function scopesFor(path: string, method: string, uploads: boolean): readonly string[] {
  if (path === MCP_PATH) return endpointScopes(uploads);
  if (path === TEMPLATES_PATH) return TEMPLATE_LIST_SCOPES;
  return (uploads ? uploadScopes(path, method) : undefined) ?? ["render"];
}

/** The answers of an operation that needs a token, with those of the sign-in added. */
const withSignIn = (responses: object): object => ({
  ...withReason(responses, "403", NO_SCOPE),
  "401": problem(
    "No token, or an unknown or expired one: sign-in-required, with WWW-Authenticate.",
  ),
});

/** Why a route with a scope answers 503 on a server with issuers, besides its own reasons. */
const ISSUER_NOT_LOADED =
  "The keys of the token's issuer have not been read yet: sign-in-unavailable, with Retry-After.";

/**
 * The answers of an operation with a scope, with the 503 of a server with issuers added. Its
 * Retry-After is required only where it is the operation's one 503.
 */
function withIssuers(responses: object): object {
  const withIt = withReason(responses, "503", ISSUER_NOT_LOADED);
  const retryAfter = {
    description: "With sign-in-unavailable: seconds until it is worth sending the request again.",
    required: !Object.hasOwn(responses, "503"),
    schema: RETRY_AFTER_SCHEMA,
  };
  return { ...withIt, "503": { ...withIt["503"], headers: { "Retry-After": retryAfter } } };
}

/** What a server offers beside the routes every one has. */
export interface Offered {
  readonly docs?: boolean;
  readonly startPage?: boolean;
  readonly examples?: boolean;
  readonly webhooks?: boolean;
  readonly uploads?: boolean;
}

/**
 * The OpenAPI document for the operator's `branding`, with the token on the routes that need one
 * when the server has sign-in (`issuers` when OpenID Connect issuers sign in too), the routes of
 * the docs where they are served, the start page unless it is off, its examples where they are
 * offered, the webhooks' keys and message where webhooks are on, and the routes of the uploaded
 * reports where the server takes them. A path it does not list answers 404.
 */
export function openApiDocument(
  branding: Branding,
  signIn: { readonly issuers: boolean } | undefined,
  {
    docs = false,
    startPage = false,
    examples = false,
    webhooks = false,
    uploads = false,
  }: Offered = {},
): object {
  const schemas = buildSchemas(branding.schemaBaseUrl);
  const schema = schemas["request-1.json"].$id;
  const reports = uploads ? uploadPaths(branding.schemaBaseUrl) : REPORT_PATHS;
  const lists = { ...reports, ...TEMPLATE_PATHS };
  const scoped = { ...postPaths(schema), ...jobPaths(schema), ...lists, ...MCP_PATHS };
  const signedIn = (operation: Operation, path: string, method: string) => ({
    ...operation,
    security: tokenWith(scopesFor(path, method, uploads)),
    responses: withSignIn(signIn?.issuers ? withIssuers(operation.responses) : operation.responses),
  });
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
        ...(signIn ? eachOperation(scoped, signedIn) : scoped),
        ...GET_PATHS,
        ...schemaPaths([...Object.keys(schemas), ...(uploads ? ["description-1.json"] : [])]),
        ...(docs ? DOCS_PATHS : {}),
        ...openMcpPaths(signIn?.issuers === true, startPage),
        ...(examples ? EXAMPLE_PATHS : {}),
        ...(webhooks ? WEBHOOK_KEY_PATHS : {}),
      },
      withCommonAnswers,
    ),
    ...(webhooks ? { webhooks: WEBHOOKS } : {}),
    components: {
      schemas: { Problem: PROBLEM, Job: JOB },
      ...(signIn ? { securitySchemes: { [BEARER]: { type: "http", scheme: "bearer" } } } : {}),
    },
  };
}
