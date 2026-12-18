// The MCP endpoint of the REST server (docs/reference/mcp.md#over-http): POST /mcp, Streamable
// HTTP without sessions, with the same sign-in, limits, wait list and jobs as REST. The Host and
// Origin are checked before the sign-in and the body (guard.ts); the body is read within
// limits.requestBytes and the JSON-RPC envelope before the SDK sees it. A browser that opens
// /mcp is sent to the start page; any other GET, and DELETE, get 405, as a server without
// sessions answers. A call ends when its caller goes away or cancels it with
// notifications/cancelled, and its render with it, so its place in the wait list comes free.
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { packageVersion } from "../../engine/index.ts";
import { createMcpHttp, ENVELOPE_BYTES } from "../../mcp/index.ts";
import { COMMON_HEADERS } from "../answer.ts";
import { readBody } from "../body.ts";
import { HttpProblem } from "../problem.ts";
import type { Handler, Route, Routes } from "../routes.ts";
import { guardHeaders, originOf } from "./guard.ts";
import { httpService } from "./service.ts";

/** The path of the MCP endpoint. */
export const MCP_PATH = "/mcp";

/** What a server's endpoint keeps: the SDK's handler and the calls that run, to cancel them. */
interface Mount {
  readonly http: ReturnType<typeof createMcpHttp>;
  /** What stops each call that runs, by its caller and its JSON-RPC id. */
  readonly running: Map<string, AbortController>;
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
    mount = { http, running: new Map() };
    mounts.set(routes, mount);
  }
  return mount;
}

/** The body as JSON, or undefined for one that is not: the SDK answers that with its parse error. */
function parsed(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return undefined;
  }
}

/** The key of a call in `running`: its caller and its JSON-RPC id, so nobody cancels another's. */
const callKey = (owner: string, id: unknown) => `${owner}\n${JSON.stringify(id)}`;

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
function webRequest(message: IncomingMessage, bytes: Uint8Array<ArrayBuffer>, origin: string) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(message.headers)) {
    if (typeof value === "string") headers.set(name, value);
    else if (Array.isArray(value)) for (const each of value) headers.append(name, each);
  }
  return new Request(`${origin}${MCP_PATH}`, { method: "POST", headers, body: bytes });
}

/** Writes the SDK's answer, and calls `done` once it is written or its caller went away. */
function write(response: ServerResponse, answer: Response, done: () => void): void {
  const headers = { ...COMMON_HEADERS, ...Object.fromEntries(answer.headers) };
  response.writeHead(answer.status, headers);
  response.once("close", done);
  if (answer.body === null) {
    response.end();
    return;
  }
  Readable.fromWeb(answer.body as NodeReadableStream<Uint8Array>).pipe(response);
}

const post: Handler = async (message, response, routes, { said }) => {
  const mount = mountOf(routes);
  const gone = new AbortController();
  response.once("close", () => {
    if (!response.writableFinished) gone.abort(new Error("The caller went away."));
  });
  const bytes = await readBody(message, routes.settings.requestBytes + ENVELOPE_BYTES);
  const body = parsed(bytes);
  const owner = routes.ownerOf(said);
  const cancels = cancelledId(body);
  if (cancels !== undefined) mount.running.get(callKey(owner, cancels))?.abort();
  const id = requestId(body);
  const key = id === undefined ? undefined : callKey(owner, id);
  if (key !== undefined) mount.running.set(key, gone);
  const origin = originOf(message, routes);
  const service = httpService(routes, {
    owner,
    caller: routes.callerOf(message.socket.remoteAddress, said),
    origin,
    signal: gone.signal,
  });
  const info = {
    title: routes.branding.name,
    version: packageVersion(),
    schemaBase: routes.branding.schemaBaseUrl,
    // the route needs a token with every scope the tools need, so a caller here may call them all
    scopes: null,
  };
  const answer = await mount.http.fetch(webRequest(message, bytes, origin), body, {
    service,
    info,
  });
  write(response, answer, () => {
    if (key !== undefined && mount.running.get(key) === gone) mount.running.delete(key);
  });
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
    405,
    { code: "method-not-allowed", detail: "The route takes POST only." },
    { allow: "POST" },
  );

/** A browser that opens /mcp goes to the start page; an MCP client's GET has no stream here. */
const get: Handler = (message, response) => {
  if (!isBrowser(message)) throw notAllowed();
  response.writeHead(302, { ...COMMON_HEADERS, location: "/" });
  response.end();
};

/** The route of the MCP endpoint: sign-in for POST; GET, which only redirects, and DELETE are open. */
export const MCP_ROUTE: Route = {
  scope: "render",
  open: ["GET", "DELETE"],
  guard: guardHeaders,
  methods: {
    POST: post,
    GET: get,
    DELETE: () => {
      throw notAllowed();
    },
  },
};
