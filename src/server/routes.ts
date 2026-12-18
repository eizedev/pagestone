// The routes of the REST API (docs/reference/rest-api.md) and how each answers. Every answer is
// marked not to be stored (answer.ts), since a PDF or a problem belongs to the one request that
// asked for it. Every error becomes Problem Details (problem.ts); nothing else reaches the caller.
import type { IncomingMessage, ServerResponse } from "node:http";
import { answerProblem, COMMON_HEADERS, json } from "./answer.ts";
import { JobTimeoutError } from "../engine/index.ts";
import { drain, readSent, type Sent } from "./body.ts";
import type { Jobs } from "./jobs/jobs.ts";
import { JOB_ROUTES } from "./jobs/routes.ts";
import { HttpProblem, problemOf, problemOfError } from "./problem.ts";
import { notReadyBecause, type ReadyState } from "./readiness.ts";
import { render, type Renderer } from "./render.ts";

/** What the routes share: the renderer, the jobs, the readiness and the OpenAPI document. */
export interface Routes extends Renderer {
  readonly ready: Readonly<ReadyState>;
  readonly openapi: object;
  readonly jobs: Jobs;
  /**
   * Who sends a request: the owner of the jobs it creates and the only one who sees them. Until
   * the server signs callers in (#34, #35) every caller is the same one.
   */
  readonly ownerOf: (message: IncomingMessage) => string;
}

/** The render request of `message`'s body, within the operator's limit. */
const sent = (message: IncomingMessage, routes: Routes): Promise<Sent> =>
  readSent(message, routes.settings.requestBytes);

/** A signal that aborts when the caller goes away before the answer is written. */
function goneSignal(response: ServerResponse): AbortSignal {
  const controller = new AbortController();
  response.on("close", () => {
    if (!response.writableFinished) controller.abort(new Error("The caller went away."));
  });
  return controller.signal;
}

/** What answers a request on a route: `id` is the part of the path a route names `{id}`. */
export type Handler = (
  message: IncomingMessage,
  response: ServerResponse,
  routes: Routes,
  id: string,
) => unknown;

/** A route: what answers each method it takes. */
type Route = Readonly<Partial<Record<"GET" | "POST" | "DELETE", Handler>>>;

/** Each route without a part of its own, by its path, with its method. */
const ROUTES: Readonly<Record<string, Route>> = {
  "/v1/render": {
    POST: async (message, response, routes) => {
      // made before the body is read, so a caller that leaves between its last byte and its turn
      // is noticed too
      const gone = goneSignal(response);
      const pdf = await render(await sent(message, routes), routes, gone).catch(
        (error: unknown) => {
          throw error instanceof JobTimeoutError ? tooSlow(error, routes) : error;
        },
      );
      response.writeHead(200, {
        ...COMMON_HEADERS,
        "content-type": "application/pdf",
        "content-length": pdf.byteLength,
      });
      response.end(pdf);
    },
  },
  "/v1/validate": {
    POST: async (message, response, routes) => {
      await sent(message, routes);
      json(response, 200, { valid: true });
    },
  },
  "/v1/openapi.json": {
    GET: (_message, response, routes) => {
      json(response, 200, routes.openapi);
    },
  },
  "/healthz": {
    GET: (_message, response) => {
      json(response, 200, { status: "ok" });
    },
  },
  "/readyz": {
    GET: (_message, response, routes) => {
      const because = notReadyBecause(routes.ready);
      if (because === undefined) json(response, 200, { status: "ready" });
      else answerProblem(response, problemOf(503, { code: "not-ready", detail: because }));
    },
  },
};

/** The problem of a render past its limit, with the way to render it anyway: a job. */
function tooSlow(error: JobTimeoutError, routes: Routes): HttpProblem {
  const problem = problemOfError(error, routes.branding);
  // every field of the problem, its type, title and status the same again
  return new HttpProblem(problem.status, {
    ...problem,
    hint: "Send the request to /v1/jobs: a job renders without a waiting connection, within jobs.timeoutMs.",
  });
}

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

/** The route of `path` and the part `{id}` of it, or undefined. */
function routeOf(path: string): { route: Route; id: string } | undefined {
  if (Object.hasOwn(ROUTES, path)) return { route: ROUTES[path] as Route, id: "" };
  for (const { pattern, route } of JOB_ROUTES) {
    const id = pattern.exec(path)?.[1];
    if (id !== undefined) return { route, id };
  }
  return undefined;
}

/** Answers one request: its route, or a problem. */
export async function handle(
  message: IncomingMessage,
  response: ServerResponse,
  routes: Routes,
): Promise<void> {
  try {
    const path = pathOf(message.url);
    const found = routeOf(path);
    if (found === undefined) {
      throw new HttpProblem(404, { code: "not-found", detail: "There is no such route." });
    }
    const { route, id } = found;
    const method = message.method ?? "";
    const handler = Object.hasOwn(route, method) ? route[method as keyof Route] : undefined;
    if (handler === undefined) {
      const allow = Object.keys(route).join(", ");
      throw new HttpProblem(
        405,
        { code: "method-not-allowed", detail: `The route takes ${allow} only.` },
        { allow },
      );
    }
    await handler(message, response, routes, id);
  } catch (error) {
    if (response.headersSent) {
      response.destroy();
      return;
    }
    const headers: Record<string, string> =
      error instanceof HttpProblem ? { ...error.headers } : {};
    answerProblem(response, problemOfError(error, routes.branding), headers);
    if (!message.complete) drain(message);
  }
}
