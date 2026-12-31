// The routes of the REST API (docs/reference/rest-api.md) and how each answers. Every answer
// carries the request's id as X-Request-Id, and is marked not to be stored (answer.ts), since a PDF
// or a problem belongs to the one request that asked for it; only the schemas, which a cache may
// keep (schemas.ts), are not. Every error becomes Problem Details (problem.ts) with that id;
// nothing else reaches the caller. Each request but a health probe writes one log line
// (requests.ts). The routes of the jobs are in jobs/routes.ts.
import type { IncomingMessage, ServerResponse } from "node:http";
import { answerProblem, json, pdf, REQUEST_ID } from "./answer.ts";
import { authorize, refuseTokenInQuery, type Needed, type SignIn } from "./auth/sign-in.ts";
import { drain, readSent, type Sent } from "./body.ts";
import { guardHeaders } from "./guard.ts";
import { docsRoute, type DocsSite } from "./docs.ts";
import { EXAMPLES_PATH, examplesRoute, type Examples } from "./examples.ts";
import type { Folders } from "./folders.ts";
import type { Jobs } from "./jobs/jobs.ts";
import { JOB_ROUTES } from "./jobs/routes.ts";
import { MCP_PATH, METADATA_PATH, METADATA_ROUTE, metadataUrlOf } from "./auth/resource.ts";
import { validity } from "../mcp/index.ts";
import { mcpRoute } from "./mcp/route.ts";
import { START_ROUTE } from "./start-page.ts";
import type { Log } from "./log.ts";
import { HttpProblem, problemOf, problemOfError } from "./problem.ts";
import { notReadyBecause, PROBES, type ReadyState } from "./readiness.ts";
import { checkReading, rendersHeld } from "./reading.ts";
import { admit, check, render, type Renderer } from "./render.ts";
import type { Reports } from "./reports/reports.ts";
import { withoutUploads } from "./reports/problems.ts";
import { reportCallerOf, uploadRoute, type Uploads } from "./reports/routes.ts";
import {
  logOnClose,
  noteProblem,
  scopeFields,
  scopeOf,
  type RequestScope,
  type Said,
} from "./requests.ts";
import { schemaRoute, type Served } from "./schemas.ts";
import { warningCodes } from "./warnings.ts";
import type { Webhooks } from "./webhooks/webhooks.ts";
import { abortedWhenGone, onOver, working } from "./closed.ts";
import { timedOut, viaJobs } from "./timeouts.ts";

/**
 * What the routes share: the renderer, the jobs, the readiness, the OpenAPI document, the schemas,
 * the log and the sign-in.
 */
export interface Routes extends Renderer {
  readonly ready: Readonly<ReadyState>;
  readonly openapi: object;
  /** The answers under /v1/schemas/ by their path (servedSchemas). */
  readonly schemas: ReadonlyMap<string, Served>;
  /** The docs served under /docs/, if the operator wants them and the installation has them. */
  readonly docs: DocsSite | undefined;
  /** The examples of the start page; undefined without the page, and on a server with sign-in. */
  readonly examples: Examples | undefined;
  readonly log: Log;
  readonly jobs: Jobs;
  /** The operator's templates and reports, taken over as their folders change. */
  readonly folders: Folders;
  /** The reports on the server, as each caller may print and list them. */
  readonly reports: Reports;
  /** The reports people upload; undefined on a server without a folder for them or without sign-in. */
  readonly uploads: Uploads | undefined;
  /** The webhooks of the jobs; undefined while webhooks.enabled is off. */
  readonly webhooks: Webhooks | undefined;
  /** The configured tokens; undefined without sign-in. */
  readonly signIn: SignIn | undefined;
  /**
   * Who sends a request, from what its sign-in noted in `said`: the owner of the jobs it creates
   * and the only one who sees them. Without sign-in every caller is the same one.
   */
  readonly ownerOf: (said: Said) => string;
  /** Who sends a request, for the turns of the wait list: its owner, or its address without sign-in. */
  readonly callerOf: (address: string | undefined, said: Said) => string;
}

/**
 * What answers a request on a route. `id` is the part of the path a route names `{id}`, and
 * `version` one it names `{version}`; `said` takes what the request's log line needs, such as the id of the job it reached.
 */
export type Handler = (
  message: IncomingMessage,
  response: ServerResponse,
  routes: Routes,
  at: { readonly id: string; readonly version?: number | undefined; readonly said: Said },
) => unknown;

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * A route: the scope a token needs for it, and what answers each method it takes. The scope is
 * required, so a new route is open only when it says so.
 */
export interface Route {
  readonly scope: Needed | "open";
  /** Methods that need another scope. */
  readonly scopes?: Readonly<Partial<Record<Method, Needed>>>;
  /** Methods that need no sign-in on a route with a scope, such as a redirect. */
  readonly open?: readonly string[];
  readonly methods: Readonly<Partial<Record<Method, Handler>>>;
}

/**
 * What `work` makes of the request in the body, a render or a check, in the caller's turn. A
 * request the server has no room for is refused before its body is read: past the wait list, or
 * when the render routes together read or hold as many bodies as the server renders and lets wait
 * (reading.ts). Past the time limit the answer is `job-timeout`.
 */
async function inTurn<T>(
  message: IncomingMessage,
  response: ServerResponse,
  routes: Routes,
  said: Said,
  work: (sent: Sent, routes: Routes, gone: AbortSignal, caller: string) => Promise<T>,
): Promise<T> {
  // made before the body is read, so a caller that leaves between its last byte and its turn is
  // noticed too
  const gone = abortedWhenGone(response).signal;
  const caller = routes.callerOf(message.socket.remoteAddress, said);
  // a request the server has no room for is refused before its body is read
  admit(routes, caller);
  // its body is held from the first byte until the answer is written and nothing works on it
  const receiving = rendersHeld(routes);
  checkReading(routes, receiving, "render requests");
  onOver(response, receiving.add(caller));
  const asked = await readSent(message, routes, reportCallerOf(routes, said, response));
  said.report = asked.report;
  return work(asked, routes, gone, caller);
}

/** Each route without a part of its own, by its path, with its methods. */
const ROUTES: Readonly<Record<string, Route>> = {
  "/v1/render": {
    scope: "render",
    methods: {
      POST: async (message, response, routes, { said }) => {
        const rendered = await inTurn(message, response, routes, said, render).catch(
          (error: unknown) => viaJobs(error, routes.settings.branding),
        );
        said.warnings = warningCodes(rendered.warnings);
        pdf(response, rendered);
      },
    },
  },
  "/v1/validate": {
    scope: "render",
    methods: {
      POST: async (message, response, routes, { said }) => {
        const warnings = await inTurn(message, response, routes, said, check).catch(
          (error: unknown) => {
            throw timedOut(error, routes.settings.branding, "check");
          },
        );
        said.warnings = warningCodes(warnings);
        json(response, 200, validity(warnings));
      },
    },
  },
  "/v1/reports": {
    scope: "render",
    methods: {
      GET: async (_message, response, routes, { said }) => {
        json(response, 200, await routes.reports.list(reportCallerOf(routes, said, response)));
      },
    },
  },
  "/v1/openapi.json": {
    scope: "open",
    methods: {
      GET: (_message, response, routes) => {
        json(response, 200, routes.openapi);
      },
    },
  },
  "/healthz": {
    scope: "open",
    methods: {
      GET: (_message, response) => {
        json(response, 200, { status: "ok" });
      },
    },
  },
  "/readyz": {
    scope: "open",
    methods: {
      GET: (_message, response, routes) => {
        const because = notReadyBecause(routes.ready);
        // how many issuers' keys are not loaded, never which: the route is open
        const notLoaded = routes.ready.issuers?.notLoaded().length ?? 0;
        const counted = notLoaded === 0 ? {} : { issuersNotLoaded: notLoaded };
        if (because === undefined) json(response, 200, { status: "ready", ...counted });
        else answerProblem(response, problemOf({ code: "not-ready", detail: because }));
      },
    },
  },
};

/**
 * A request target as an address: its path names the route, its query changes nothing but a
 * token sent there, and the host is the caller's to send.
 */
function targetOf(target = "/"): URL {
  try {
    // only a path: a target with a host of its own, such as `//host/v1/render`, names no route
    if (!target.startsWith("/") || target.startsWith("//")) throw new Error("no path");
    return new URL(target, "http://server");
  } catch {
    throw new HttpProblem({
      code: "request-syntax",
      detail: "The request target is no path.",
    });
  }
}

/** The path of the public keys that sign the webhooks. */
const WEBHOOK_KEYS = "/v1/webhook-keys";

/**
 * The route of the webhooks' public keys, open to everyone, like the schemas: a receiver reads
 * them to verify a webhook, and they let nobody sign one.
 */
const webhookKeysRoute = (webhooks: Webhooks): Route => ({
  scope: "open",
  methods: {
    GET: (_message, response) => {
      json(response, 200, { keys: webhooks.publicKeys });
    },
  },
});

/** A route, its path as the route table, the schemas or the docs name it, and the parts in `path`. */
interface Found {
  readonly route: Route;
  readonly named: string;
  readonly id: string;
  readonly version?: number | undefined;
}

/**
 * The route of `path`: its path as the route table, the schemas or the docs name it, and the
 * parts `{id}` and `{version}` of it. `method` tells apart two routes one path fits.
 */
function found(path: string, method: string, routes: Routes): Found | undefined {
  const upload = routes.uploads && uploadRoute(path, method);
  if (upload !== undefined) return upload;
  if (Object.hasOwn(ROUTES, path)) return { route: ROUTES[path] as Route, named: path, id: "" };
  if (path === MCP_PATH)
    return { route: mcpRoute(routes.uploads !== undefined), named: path, id: "" };
  if (path === METADATA_PATH && routes.signIn?.issuers !== undefined) {
    return { route: METADATA_ROUTE, named: path, id: "" };
  }
  if (path === "/" && routes.settings.server.startPage === "on") {
    return { route: START_ROUTE, named: path, id: "" };
  }
  if (path === WEBHOOK_KEYS && routes.webhooks !== undefined) {
    return { route: webhookKeysRoute(routes.webhooks), named: path, id: "" };
  }
  const schema = routes.schemas.get(path);
  if (schema !== undefined) return { route: schemaRoute(schema), named: path, id: "" };
  return foundBelow(path, routes);
}

/** The route of a path that names a page of the docs, an example or a job. */
function foundBelow(path: string, routes: Routes): Found | undefined {
  if (routes.docs !== undefined && (path === "/docs" || path.startsWith("/docs/"))) {
    // the route's name, never the page the caller asked for
    return { route: docsRoute(routes.docs), named: "/docs/{page}", id: path.slice("/docs".length) };
  }
  if (routes.examples !== undefined && path.startsWith(EXAMPLES_PATH)) {
    const id = path.slice(EXAMPLES_PATH.length);
    return { route: examplesRoute(routes.examples), named: `${EXAMPLES_PATH}{file}`, id };
  }
  for (const { pattern, path: named, route } of JOB_ROUTES) {
    const id = pattern.exec(path)?.[1];
    if (id !== undefined) return { route, named, id };
  }
  return undefined;
}

/**
 * The handler of `message` and the part `{id}` of its path, or the problem it answers with; notes
 * in `said` what the log needs.
 */
function routeOf(message: IncomingMessage, routes: Routes, said: Said) {
  const target = targetOf(message.url);
  refuseTokenInQuery(target);
  const method = message.method ?? "";
  const at = found(target.pathname, method, routes);
  if (at === undefined) {
    said.reason = "not_found";
    throw new HttpProblem({
      code: "not-found",
      detail: "There is no such route.",
      ...(routes.uploads === undefined && withoutUploads(target.pathname)),
    });
  }
  const { methods } = at.route;
  const handler = Object.hasOwn(methods, method)
    ? methods[method as keyof typeof methods]
    : undefined;
  if (handler === undefined) {
    said.reason = "method_not_allowed";
    const allow = Object.keys(methods).join(", ");
    throw new HttpProblem(
      {
        code: "method-not-allowed",
        detail: `The route takes ${allow} only.`,
        ...(routes.uploads === undefined && withoutUploads(target.pathname)),
      },
      { allow },
    );
  }
  // a fixed text of the route table or a schema's, never the path as the caller sent it
  said.route = `${method} ${at.named}`;
  const { route, id, version } = at;
  const scope = route.scopes?.[method as Method] ?? route.scope;
  const needed = scope === "open" || route.open?.includes(method) === true ? undefined : scope;
  return { handler, id, version, probe: PROBES.has(at.named), needed };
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
export const handle = (
  message: IncomingMessage,
  response: ServerResponse,
  routes: Routes,
): Promise<void> => working(response, () => answered(message, response, routes));

async function answered(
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
    const { handler, id, version, probe: isProbe, needed } = routeOf(message, routes, said);
    probe = isProbe;
    // a probe names the server as its platform reaches it, often by an address no setting knows
    if (!isProbe) guardHeaders(message, routes);
    if (needed !== undefined) {
      const metadata = metadataUrlOf(message, routes);
      await authorize(message, routes.signIn, needed, said, metadata);
    }
    await handler(message, response, routes, { id, version, said });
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
    const problem = problemOfError(error, routes.settings.branding);
    noteProblem(said, problem, error);
    said.warnings = warningCodes(problem.warnings);
    // a target that is no path reached no route and named none
    if (said.route === undefined) said.reason ??= "bad_request";
    if (problem.code === "internal-error") logUnexpected(routes, scope, said.route, error);
    answerProblem(response, problem, headers);
    if (!message.complete) drain(message);
  }
}
