// How long the server waits for a caller's request, and how many connections it holds
// (docs/reference/rest-api.md#connections). Without them a caller could hold connections open by
// sending a request slowly, or by opening many, until the server's sockets and memory ran out.
// The time limits count until the request has arrived; the render after it has its own limit,
// limits.jobTimeoutMs.
import { createServer, type RequestListener, type Server, type ServerOptions } from "node:http";
import type { ServerSettings } from "../engine/index.ts";
import type { Log } from "./log.ts";

/**
 * How long an idle kept-alive connection stays open for the caller's next request: Node's own
 * value. A proxy in front should close its idle connections sooner.
 */
const KEEP_ALIVE_MS = 5000;

/**
 * How often Node checks the connections against the time limits: a request is cut off at most
 * this long after its limit passed. Node's own 30 s would let a 15 s limit stretch to 45 s.
 */
const CHECK_EVERY_MS = 1000;

/** How long after a line on refused connections the next one may come. */
const DROP_LINE_EVERY_MS = 60_000;

/** The options of the HTTP server from the server's settings. */
const httpOptionsOf = (settings: ServerSettings): ServerOptions => ({
  headersTimeout: settings.headersTimeoutMs,
  requestTimeout: settings.requestTimeoutMs,
  keepAliveTimeout: KEEP_ALIVE_MS,
  connectionsCheckingInterval: CHECK_EVERY_MS,
});

/**
 * Why the time limits do not fit together, or undefined: a request's headers are part of it, and
 * Node refuses a headers limit longer than the request's.
 */
export function connectionsProblem(settings: ServerSettings): string | undefined {
  const { headersTimeoutMs, requestTimeoutMs } = settings;
  if (headersTimeoutMs <= requestTimeoutMs) return undefined;
  return (
    `server.headersTimeoutMs (${String(headersTimeoutMs)}) is longer than ` +
    `server.requestTimeoutMs (${String(requestTimeoutMs)}), which includes the headers.`
  );
}

/**
 * Caps the connections `server` holds at `settings.maxConnections`: Node closes a connection past
 * it at once, without an answer. The log says so at `warn` at the first one, then once a minute
 * while more come, with how many it closed since its last line, so a flood does not flood the log.
 */
function capConnections(server: Server, settings: ServerSettings, log: Log): void {
  server.maxConnections = settings.maxConnections;
  let dropped = 0;
  let quiet: NodeJS.Timeout | undefined;
  const write = () => {
    log.write(
      "warn",
      "connections_full",
      `The server holds server.maxConnections (${String(settings.maxConnections)}) connections and closed new ones.`,
      { dropped },
    );
    dropped = 0;
  };
  // while connections are closed, one line a minute; after a quiet minute, the next comes at once
  const summarize = () => {
    quiet = undefined;
    if (dropped === 0) return;
    write();
    quiet = setTimeout(summarize, DROP_LINE_EVERY_MS).unref();
  };
  server.on("drop", () => {
    dropped += 1;
    if (quiet !== undefined) return;
    write();
    // a timer that keeps nothing alive: a stopping server writes no last line
    quiet = setTimeout(summarize, DROP_LINE_EVERY_MS).unref();
  });
}

/** The HTTP server of `listener`, with the time limits and the cap on connections of `settings`. */
export function createHttpServer(
  settings: ServerSettings,
  log: Log,
  listener: RequestListener,
): Server {
  const server = createServer(httpOptionsOf(settings), listener);
  capConnections(server, settings, log);
  return server;
}
