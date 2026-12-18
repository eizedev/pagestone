// The checks against DNS rebinding (docs/reference/mcp.md#over-http): a request's Host must name
// this server, a loopback name, the host of server.publicUrl or the address it listens on, and an
// Origin, which only a browser sends, is refused. Both run before the sign-in and the body. The
// REST routes can take the same guard (#326).
import type { IncomingMessage } from "node:http";
import { refusedHeaders } from "../../mcp/index.ts";
import { HttpProblem } from "../problem.ts";
import type { Routes } from "../routes.ts";

/** The addresses that mean every interface: no host a caller can name. */
const WILDCARDS: ReadonlySet<string> = new Set(["0.0.0.0", "::", "[::]"]);

/** The host names a request may name in its Host: besides the loopback names, which always pass. */
function allowedHosts({ settings }: Routes): string[] {
  const { host, publicUrl } = settings.server;
  const hosts = publicUrl === "" ? [] : [new URL(publicUrl).hostname];
  if (!WILDCARDS.has(host)) hosts.push(host.includes(":") ? `[${host}]` : host);
  return hosts;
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
        ? "Set server.publicUrl to the address callers reach the server at."
        : "Call the endpoint from an MCP client, not from a web page.",
  });
}

/**
 * The origin callers reach the server at, for the links in its answers: server.publicUrl, else
 * the Host the request named, which the guard checked.
 */
export function originOf(message: IncomingMessage, { settings }: Routes): string {
  const { publicUrl } = settings.server;
  if (publicUrl !== "") return new URL(publicUrl).origin;
  return `http://${message.headers.host ?? "localhost"}`;
}
