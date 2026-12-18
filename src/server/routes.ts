// The routes of the REST API (docs/reference/rest-api.md) and how each answers. Every answer is
// marked not to be stored, since a PDF or a problem belongs to the one request that asked for it,
// except the schemas, which a cache may keep (schemas.ts); each carries the request's id as
// X-Request-Id. Every error becomes Problem Details (problem.ts)
// with that id; nothing else reaches the caller. Each request but a health probe writes one log
// line (requests.ts).
import type { IncomingMessage, ServerResponse } from "node:http";
import { drain, formOf, readBody, sentRequest } from "./body.ts";
import type { Log } from "./log.ts";
import { HttpProblem, problemOf, problemOfError, type Problem } from "./problem.ts";
import { notReadyBecause, type ReadyState } from "./readiness.ts";
import { render, type Renderer } from "./render.ts";
import { logOnClose, scopeFields, scopeOf, type RequestScope, type Said } from "./requests.ts";
import { answerServed, type Served } from "./schemas.ts";

/** What the routes share: the renderer, the readiness, the OpenAPI document, the schemas and the log. */
export interface Routes extends Renderer {
  readonly ready: Readonly<ReadyState>;
  readonly openapi: object;
  /** The answers under /v1/schemas/ by their path (servedSchemas). */
  readonly schemas: ReadonlyMap<string, Served>;
  readonly log: Log;
}

const COMMON_HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

/** Writes `body` as JSON with `status`. */
function json(response: ServerResponse, status: number, body: unknown, type = "application/json") {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    ...COMMON_HEADERS,
    "content-type": `${type}; charset=utf-8`,
    "content-length": Buffer.byteLength(text),
  });
  response.end(text);
}

/** The header that carries a request's id, set on every answer before anything else (handle). */
const REQUEST_ID = "x-request-id";

/** Writes a problem with the request's id, and the headers it needs. */
function answerProblem(
  response: ServerResponse,
  problem: Problem,
  headers: Readonly<Record<string, string>> = {},
) {
  for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
  const requestId = String(response.getHeader(REQUEST_ID));
  json(response, problem.status, { ...problem, requestId }, "application/problem+json");
}

/** The render request of `message`'s body: its type checked first, then read within the limit. */
async function sent(message: IncomingMessage, routes: Routes) {
  const contentType = message.headers["content-type"] ?? "";
  const form = formOf(contentType);
  const bytes = await readBody(message, routes.settings.requestBytes);
  return sentRequest(bytes, form, contentType);
}

/** A signal that aborts when the caller goes away before the answer is written. */
function goneSignal(response: ServerResponse): AbortSignal {
  const controller = new AbortController();
  response.on("close", () => {
    if (!response.writableFinished) controller.abort(new Error("The caller went away."));
  });
  return controller.signal;
}

type Handler = (message: IncomingMessage, response: ServerResponse, routes: Routes) => unknown;

/** A route: its method, its handler, and whether it is a health probe, which writes no log line. */
interface Route {
  readonly method: "GET" | "POST";
  readonly handle: Handler;
  readonly probe?: true;
}

/** Each route, by its path. */
const ROUTES: Readonly<Record<string, Route>> = {
  "/v1/render": {
    method: "POST",
    handle: async (message, response, routes) => {
      // made before the body is read, so a caller that leaves between its last byte and its turn
      // is noticed too
      const gone = goneSignal(response);
      const pdf = await render(await sent(message, routes), routes, gone);
      response.writeHead(200, {
        ...COMMON_HEADERS,
        "content-type": "application/pdf",
        "content-length": pdf.byteLength,
      });
      response.end(pdf);
    },
  },
  "/v1/validate": {
    method: "POST",
    handle: async (message, response, routes) => {
      await sent(message, routes);
      json(response, 200, { valid: true });
    },
  },
  "/v1/openapi.json": {
    method: "GET",
    handle: (_message, response, routes) => {
      json(response, 200, routes.openapi);
    },
  },
  "/healthz": {
    method: "GET",
    probe: true,
    handle: (_message, response) => {
      json(response, 200, { status: "ok" });
    },
  },
  "/readyz": {
    method: "GET",
    probe: true,
    handle: (_message, response, routes) => {
      const because = notReadyBecause(routes.ready);
      if (because === undefined) json(response, 200, { status: "ready" });
      else answerProblem(response, problemOf(503, { code: "not-ready", detail: because }));
    },
  },
};

/** The path of a request target: a query changes nothing, and the host is the caller's to send. */
function pathOf(target = "/"): string {
  try {
    // only a path: a target with a host of its own, such as `//host/v1/render`, names no route
    if (!target.startsWith("/") || target.startsWith("//")) throw new Error("no path");
    return new URL(target, "http://server").pathname;
  } catch {
    throw new HttpProblem(400, {
      code: "request-syntax",
      detail: "The request target is no path.",
    });
  }
}

/** The route of a schema or their list: its answer was made at the start. */
const schemaRoute = (answer: Served): Route => ({
  method: "GET",
  handle: (message, response) => {
    answerServed(message, response, answer);
  },
});

/** The route at `path`: one of the table, or a schema. */
function routeAt(path: string, routes: Routes): Route | undefined {
  if (Object.hasOwn(ROUTES, path)) return ROUTES[path];
  const answer = routes.schemas.get(path);
  return answer === undefined ? undefined : schemaRoute(answer);
}

/** The route of `message`, or the problem it answers with; notes in `said` what the log needs. */
function routeOf(message: IncomingMessage, routes: Routes, said: Said) {
  const path = pathOf(message.url);
  const route = routeAt(path, routes);
  if (route === undefined) {
    said.reason = "not_found";
    throw new HttpProblem(404, { code: "not-found", detail: "There is no such route." });
  }
  if (message.method !== route.method) {
    said.reason = "method_not_allowed";
    throw new HttpProblem(
      405,
      { code: "method-not-allowed", detail: `The route takes ${route.method} only.` },
      { allow: route.method },
    );
  }
  // a fixed text of the route table or a schema's, never the path as the caller sent it
  said.route = `${route.method} ${path}`;
  return route;
}

/** Writes the `error` line of an error nobody planned for: its kind, its message only at debug. */
function logUnexpected(
  routes: Routes,
  scope: RequestScope,
  route: string | undefined,
  error: unknown,
) {
  const kind = error instanceof Error ? error.name : typeof error;
  // the message may quote the request, so only where the operator asked for everything
  const detail = routes.log.enabled("debug") && error instanceof Error ? error.message : undefined;
  routes.log.write("error", "error", `An unexpected error (${kind}) stopped the request.`, {
    ...scopeFields(scope),
    route,
    error: kind,
    detail,
  });
}

/** Answers one request: its route, or a problem. */
export async function handle(
  message: IncomingMessage,
  response: ServerResponse,
  routes: Routes,
): Promise<void> {
  const scope = scopeOf(message, routes.settings.log.address === "on");
  response.setHeader(REQUEST_ID, scope.requestId);
  const said: Said = {};
  let probe = false;
  logOnClose(routes.log, scope, response, () => (probe ? undefined : said));
  try {
    const route = routeOf(message, routes, said);
    probe = route.probe === true;
    await route.handle(message, response, routes);
  } catch (error) {
    // a caller that went away, as its body was read or its answer written: nobody to answer, and
    // no fault of the server's
    if (message.socket.destroyed) return;
    if (response.headersSent) {
      // the answer broke off: the server's fault, and the line says so
      said.reason = "broken";
      logUnexpected(routes, scope, said.route, error);
      response.destroy();
      return;
    }
    const headers: Record<string, string> =
      error instanceof HttpProblem ? { ...error.headers } : {};
    const problem = problemOfError(error, routes.branding);
    said.code = problem.code;
    // a target that is no path reached no route and named none
    if (said.route === undefined) said.reason ??= "bad_request";
    if (problem.code === "internal") logUnexpected(routes, scope, said.route, error);
    answerProblem(response, problem, headers);
    if (!message.complete) drain(message);
  }
}
