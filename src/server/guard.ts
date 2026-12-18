// The checks against DNS rebinding and cross-origin posts (docs/reference/rest-api.md#host-and-origin):
// a request's Host must name this server, a loopback name, the host of server.publicUrl, one of
// server.allowedHosts or the address it listens on, and an Origin, which only a browser sends, is refused. Both run on every
// route but the health probes, before the sign-in and the body (routes.ts).
import type { IncomingMessage } from "node:http";
import { refusedHeaders } from "../mcp/index.ts";
import { HttpProblem } from "./problem.ts";
import type { Routes } from "./routes.ts";

/** The addresses that mean every interface: no host a caller can name. */
const WILDCARDS: ReadonlySet<string> = new Set(["0.0.0.0", "::", "[::]"]);

/** `host` as a Host header names it: an IPv6 address in brackets. */
const asInHost = (host: string) => (host.includes(":") ? `[${host}]` : host);

/** The host names a request may name in its Host: besides the loopback names, which always pass. */
function allowedHosts({ settings }: Routes): string[] {
  const { host, publicUrl, allowedHosts: listed } = settings.server;
  const hosts = publicUrl === "" ? [] : [new URL(publicUrl).hostname];
  if (!WILDCARDS.has(host)) hosts.push(asInHost(host));
  return [...hosts, ...listed.map(asInHost)];
}

/** Refuses a request whose Host is not this server's, or that a browser page sends (Origin). */
export function guardHeaders(message: IncomingMessage, routes: Routes): void {
  const { host, origin } = message.headers;
  const refused = refusedHeaders(host, origin, { hosts: allowedHosts(routes), origins: [] });
  if (refused === undefined) return;
  throw new HttpProblem(403, {
    code: refused === "host" ? "host-refused" : "origin-refused",
    detail:
      refused === "host"
        ? "The Host header names no address of this server."
        : "The server takes no request a browser page sends.",
    hint:
      refused === "host"
        ? "Set server.publicUrl to the address callers reach the server at, or list the name in server.allowedHosts; behind a proxy, let it pass on the Host the caller sent."
        : "Call the server from a program, such as an MCP client, not from a web page.",
  });
}
