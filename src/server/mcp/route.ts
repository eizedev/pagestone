// The MCP endpoint of the REST server (docs/reference/mcp.md#over-http): POST /mcp, Streamable
// HTTP without sessions, with the same sign-in, limits, wait list and jobs as REST. The Host and
// Origin are checked before the sign-in and the body, as on every route (../guard.ts); the body
// is read within limits.requestBytes and the JSON-RPC envelope before the SDK sees it. A browser that opens
// /mcp is sent to the start page; any other GET, and DELETE, get 405, as a server without
// sessions answers. A call ends when its caller goes away or cancels it with
// notifications/cancelled, and its render with it, so its place in the wait list comes free.
import type { IncomingMessage, ServerResponse } from "node:http";
import { pipeline, Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { packageVersion, unreadableText } from "../../engine/index.ts";
import { warningCodes } from "../warnings.ts";
import { createMcpHttp, ENVELOPE, ENVELOPE_BYTES, TOOL_SCOPE, TOOLS } from "../../mcp/index.ts";
import { COMMON_HEADERS, json } from "../answer.ts";
import { readBody } from "../body.ts";
import { noteProblem } from "../requests.ts";
import { busy, HttpProblem } from "../problem.ts";
import { retryAfter } from "../render-times.ts";
import type { Handler, Route, Routes } from "../routes.ts";
import { baseOf, MCP_PATH, publicPathOf } from "../auth/resource.ts";
import { httpService } from "./service.ts";
import { onClose } from "../closed.ts";

/** What a server's endpoint keeps: the SDK's handler, the calls that run, and how many requests. */
interface Mount {
  readonly http: ReturnType<typeof createMcpHttp>;
  /** What stops each call that runs, by its caller, its address and its JSON-RPC id. */
  readonly running: Map<string, AbortController>;
  /** The requests whose body is read or held now. */
  inFlight: number;
}

/** The endpoint of each server, made at its first MCP request. */
const mounts = new WeakMap<Routes, Mount>();

function mountOf(routes: Routes): Mount {
  let mount = mounts.get(routes);
  if (mount === undefined) {
    // the SDK's refusals of a client's mistakes: their kind only, the message may quote the body
    const http = createMcpHttp((error) => {
      routes.log.write("debug", "debug", `The MCP layer refused a request (${error.name}).`, {});
    });
    mount = { http, running: new Map(), inFlight: 0 };
    mounts.set(routes, mount);
  }
  return mount;
}

/**
 * How many requests the MCP endpoint of `routes` holds now, whose body is read or held.
 * @internal a test seam: the tests wait until a request is held, rather than for a guessed time.
 */
export const heldRequests = (routes: Routes): number => mounts.get(routes)?.inFlight ?? 0;

/**
 * Counts a request against the requests the endpoint holds at once, before its body is read: as
 * many as the server renders and lets wait, since each may hold a body of limits.requestBytes,
 * and one more, whose render reads the tool result server-busy. Past it, 429 with Retry-After,
 * and the body is not read.
 */
function admitRequest(mount: Mount, routes: Routes, response: ServerResponse): void {
  const { slots, times, settings } = routes;
  if (mount.inFlight > slots.count + settings.concurrency.waitList) {
    throw busy(
      "The MCP endpoint holds as many requests as the server renders and lets wait.",
      retryAfter(times.waitMs(0, slots.count, slots.full)),
    );
  }
  mount.inFlight += 1;
  onClose(response, () => {
    mount.inFlight -= 1;
  });
}

/** The longest JSON-RPC id a call may be cancelled by. */
const ID_LENGTH = 200;

/**
 * The key of a call in `running`, or undefined for an id that cancels nothing: its caller, its
 * address and its id, a text or a number. Without sessions, two clients of one token at one
 * address may share an id; the second call then cannot be cancelled by notification (decision on
 * #40: a closed connection still stops it).
 */
function callKey(owner: string, address: string | undefined, id: unknown): string | undefined {
  if (typeof id !== "string" && typeof id !== "number") return undefined;
  const text = JSON.stringify(id);
  return text.length > ID_LENGTH ? undefined : JSON.stringify([owner, address ?? "", text]);
}

/**
 * The body as JSON, or undefined when it is no JSON: the SDK answers that with a JSON-RPC parse
 * error. A body that is not UTF-8 gets 400 here, so the SDK, which decodes leniently, never reads
 * other JSON than the checks before it did. A body deeper or with more values than a request in
 * its envelope can hold gets 422 before JSON.parse builds it, as REST answers such a request.
 */
function parsed(bytes: Uint8Array): unknown {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new HttpProblem({ code: "request-syntax", detail: "The body is not UTF-8." });
  }
  const unreadable = unreadableText(text, ENVELOPE);
  if (unreadable !== undefined) {
    throw new HttpProblem({
      code: "request-invalid",
      detail: "The request is not a valid render request.",
      errors: [unreadable],
    });
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The method of a JSON-RPC message, or undefined for a batch or anything else. */
function methodOf(message: unknown): unknown {
  return typeof message === "object" && message !== null && !Array.isArray(message)
    ? (message as { method?: unknown }).method
    : undefined;
}

/** The tool a tools/call names, for the log: only one of the tools' names, never the caller's text. */
function toolOf(message: unknown): string | undefined {
  if (typeof message !== "object" || message === null) return undefined;
  const { method, params } = message as { method?: unknown; params?: { name?: unknown } };
  const name = method === "tools/call" ? params?.name : undefined;
  return typeof name === "string" && Object.hasOwn(TOOLS, name) ? name : undefined;
}

/** The id of the call a notifications/cancelled names, or undefined for any other message. */
function cancelledId(message: unknown): unknown {
  if (typeof message !== "object" || message === null) return undefined;
  const { method, params } = message as { method?: unknown; params?: { requestId?: unknown } };
  return method === "notifications/cancelled" ? params?.requestId : undefined;
}

/** The JSON-RPC id of a request, or undefined for a notification or a batch. */
function requestId(message: unknown): unknown {
  if (typeof message !== "object" || message === null || Array.isArray(message)) return undefined;
  return (message as { id?: unknown }).id;
}

/** The request as the SDK takes it: its method, headers and bytes, at the address it reached. */
function webRequest(
  message: IncomingMessage,
  bytes: Uint8Array<ArrayBuffer>,
  origin: string,
  signal: AbortSignal,
) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(message.headers)) {
    if (typeof value === "string") headers.set(name, value);
    else if (Array.isArray(value)) for (const each of value) headers.append(name, each);
  }
  return new Request(`${origin}${MCP_PATH}`, { method: "POST", headers, body: bytes, signal });
}

/** Writes the SDK's answer; a caller that goes away ends its stream, such as a subscription. */
function write(response: ServerResponse, answer: Response): void {
  const headers = { ...COMMON_HEADERS, ...Object.fromEntries(answer.headers) };
  response.writeHead(answer.status, headers);
  const { body } = answer;
  if (body === null) {
    response.end();
    return;
  }
  // pipeline ends the stream when the caller goes away, and takes its errors
  pipeline(Readable.fromWeb(body as NodeReadableStream<Uint8Array>), response, () => undefined);
}

/**
 * The answer to subscriptions/listen: this server has no events to send, and a stream that stays
 * open would hold one of the endpoint's places for as long as its client keeps it.
 */
function noSubscriptions(response: ServerResponse, id: unknown): void {
  if (id === undefined) {
    // a notification gets no answer
    response.writeHead(202, COMMON_HEADERS);
    response.end();
    return;
  }
  const error = { code: -32601, message: "This server has no subscriptions." };
  const echoed = typeof id === "string" || typeof id === "number" ? id : null;
  json(response, 200, { jsonrpc: "2.0", id: echoed, error });
}

/** Registers the call `key` as running until its answer is written or its caller left. */
function register(
  mount: Mount,
  key: string | undefined,
  gone: AbortController,
  response: ServerResponse,
) {
  // a call with the same key keeps its place: an id that runs twice cancels only the first
  if (key === undefined || mount.running.has(key)) return;
  mount.running.set(key, gone);
  onClose(response, () => mount.running.delete(key));
}

const post: Handler = async (message, response, routes, { said }) => {
  // a caller that left during the sign-in is not counted: it closed before this step was added
  if (message.destroyed || response.destroyed) return;
  const mount = mountOf(routes);
  admitRequest(mount, routes, response);
  const gone = new AbortController();
  onClose(response, () => {
    if (!response.writableFinished) gone.abort(new Error("The caller went away."));
  });
  const bytes = await readBody(message, routes.settings.requestBytes + ENVELOPE_BYTES);
  const body = parsed(bytes);
  if (methodOf(body) === "subscriptions/listen") {
    noSubscriptions(response, requestId(body));
    return;
  }
  const owner = routes.ownerOf(said);
  const address = message.socket.remoteAddress;
  const cancels = callKey(owner, address, cancelledId(body));
  if (cancels !== undefined) mount.running.get(cancels)?.abort();
  register(mount, callKey(owner, address, requestId(body)), gone, response);
  const origin = baseOf(message, routes.settings.server);
  said.tool = toolOf(body);
  const service = httpService(routes, {
    owner,
    caller: routes.callerOf(address, said),
    origin,
    signal: gone.signal,
    failed: (problem, error) => {
      noteProblem(said, problem, error);
    },
    reached: (jobId) => {
      said.jobId = jobId;
    },
    warned: (warnings) => {
      said.warnings = warningCodes(warnings);
    },
  });
  const info = {
    title: routes.settings.branding.name,
    version: packageVersion(),
    schemaBase: routes.settings.branding.schemaBaseUrl,
  };
  const request = webRequest(message, bytes, origin, gone.signal);
  write(response, await mount.http.fetch(request, body, { service, info }));
};

/** Whether a GET is a browser opening the address, not an MCP client. */
function isBrowser(message: IncomingMessage): boolean {
  const accept = message.headers.accept ?? "";
  const client =
    Object.keys(message.headers).some((name) => name.startsWith("mcp-")) ||
    message.headers.authorization !== undefined;
  return accept.includes("text/html") && !accept.includes("text/event-stream") && !client;
}

/** The answer to a GET or DELETE of an MCP client: a server without sessions has no stream. */
const notAllowed = () =>
  new HttpProblem(
    { code: "method-not-allowed", detail: "The route takes POST only." },
    { allow: "POST" },
  );

/** A browser that opens /mcp goes to the start page; an MCP client's GET has no stream here. */
const get: Handler = (message, response, routes) => {
  // without the start page, a browser gets what any GET gets
  if (!isBrowser(message) || routes.settings.server.startPage === "off") throw notAllowed();
  response.writeHead(302, {
    ...COMMON_HEADERS,
    location: `${publicPathOf(routes.settings.server)}/`,
  });
  response.end();
};

/** The route of the MCP endpoint: sign-in for POST; GET, which only redirects, and DELETE are open. */
export const MCP_ROUTE: Route = {
  scope: TOOL_SCOPE,
  open: ["GET", "DELETE"],
  methods: {
    POST: post,
    GET: get,
    DELETE: () => {
      throw notAllowed();
    },
  },
};
