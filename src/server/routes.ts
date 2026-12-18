// The routes of the REST API (docs/reference/rest-api.md) and how each answers. Every answer is
// marked not to be stored, since a PDF or a problem belongs to the one request that asked for it.
// Every error becomes Problem Details (problem.ts); nothing else reaches the caller.
import type { IncomingMessage, ServerResponse } from "node:http";
import { formOf, readBody, sentRequest } from "./body.ts";
import { HttpProblem, problemOf, problemOfError, type Problem } from "./problem.ts";
import { notReadyBecause, type ReadyState } from "./readiness.ts";
import { render, type Renderer } from "./render.ts";

/** What the routes share: the renderer, the readiness and the OpenAPI document. */
export interface Routes extends Renderer {
  readonly ready: Readonly<ReadyState>;
  readonly openapi: object;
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

/** Writes a problem, with the headers it needs. */
function answerProblem(
  response: ServerResponse,
  problem: Problem,
  headers: Readonly<Record<string, string>> = {},
) {
  for (const [name, value] of Object.entries(headers)) response.setHeader(name, value);
  json(response, problem.status, problem, "application/problem+json");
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

/** Each route, by its path, with its method. */
const ROUTES: Readonly<Record<string, { method: "GET" | "POST"; handle: Handler }>> = {
  "/v1/render": {
    method: "POST",
    handle: async (message, response, routes) => {
      // made before the body is read, so a caller that leaves while sending it is noticed too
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
    handle: (_message, response) => {
      json(response, 200, { status: "ok" });
    },
  },
  "/readyz": {
    method: "GET",
    handle: (_message, response, routes) => {
      const because = notReadyBecause(routes.ready);
      if (because === undefined) json(response, 200, { status: "ready" });
      else answerProblem(response, problemOf(503, { code: "not-ready", detail: because }));
    },
  },
};

/** How long the rest of a refused body may flow on before its connection ends. */
const DRAIN_MS = 2000;

/**
 * Lets the rest of a body the server refused, such as one over the limit, flow on unread for a
 * moment, then ends the connection. Ending it at once would reset it while the caller still sends,
 * and the caller would see the reset instead of the answer; letting it flow without an end would
 * let a caller send without a bound.
 */
function drain(message: IncomingMessage): void {
  const timer = setTimeout(() => message.socket.destroy(), DRAIN_MS);
  message.once("end", () => {
    clearTimeout(timer);
  });
  message.resume();
}

/** The path of a request target: a query changes nothing, and the host is the caller's to send. */
function pathOf(target = "/"): string {
  try {
    return new URL(target, "http://server").pathname;
  } catch {
    throw new HttpProblem(400, {
      code: "request-syntax",
      detail: "The request target is no path.",
    });
  }
}

/** Answers one request: its route, or a problem. */
export async function handle(
  message: IncomingMessage,
  response: ServerResponse,
  routes: Routes,
): Promise<void> {
  try {
    const path = pathOf(message.url);
    const route = Object.hasOwn(ROUTES, path) ? ROUTES[path] : undefined;
    if (route === undefined) {
      throw new HttpProblem(404, { code: "not-found", detail: "There is no such route." });
    }
    if (message.method !== route.method) {
      throw new HttpProblem(
        405,
        { code: "method-not-allowed", detail: `The route takes ${route.method} only.` },
        { allow: route.method },
      );
    }
    await route.handle(message, response, routes);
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
