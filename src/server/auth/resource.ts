// The server as an OAuth protected resource (RFC 9728, docs/reference/mcp.md#signing-in-from-an-mcp-client):
// one resource, its MCP endpoint, whose tokens REST takes too. Its metadata names the first
// issuer as the authorization server, so an MCP client finds where to sign in; the 401 and 403
// of a server with issuers point at it. The resource is server.publicUrl's, or, without one, the
// Host a request named, which then only names it: an issuer's token needs its audience.
import type { IncomingMessage } from "node:http";
import type { ServerSettings } from "../../engine/index.ts";
import { json } from "../answer.ts";
import type { Route, Routes } from "../routes.ts";

/** The path of the MCP endpoint, the protected resource. */
export const MCP_PATH = "/mcp";

/** The path of the resource's metadata: the well-known prefix before the resource's path. */
export const METADATA_PATH = `/.well-known/oauth-protected-resource${MCP_PATH}`;

/** server.publicUrl without its trailing slash: the base of every address the server names. */
const trimmed = (publicUrl: string) => publicUrl.replace(/(?<!\/)\/+$/, "");

/**
 * The path a proxy serves the server under: server.publicUrl's, without its trailing slash, or
 * empty. For links that keep the visitor's scheme and host; one slash at its start, so it never
 * reads as an address of another host.
 */
export const publicPathOf = ({ publicUrl }: ServerSettings): string =>
  publicUrl === ""
    ? ""
    : new URL(publicUrl).pathname.replace(/(?<!\/)\/+$/, "").replace(/^\/+/, "/");

/**
 * The address callers reach the server at, for the links in its answers: server.publicUrl, else
 * the Host the request named. A Host that is more than a name and a port, such as one with a user
 * or a path, names nothing: the loopback name with the port the request came in on stands for it.
 */
export function baseOf(message: IncomingMessage, { publicUrl }: ServerSettings): string {
  if (publicUrl !== "") return trimmed(publicUrl);
  const fallback = `http://localhost:${String(message.socket.localPort ?? 80)}`;
  const host = message.headers.host ?? "";
  // a name, an IPv4 or bracketed IPv6 address, and a port: no user, path, query or quote
  if (!/^[\w.-]+(:\d+)?$|^\[[\da-f:.]+\](:\d+)?$/i.test(host)) return fallback;
  return URL.canParse(`http://${host}`) ? new URL(`http://${host}`).origin : fallback;
}

/** The MCP resource a token's aud may name, on a server with server.publicUrl; else undefined. */
export function publicResourceOf({ publicUrl }: ServerSettings): string | undefined {
  return publicUrl === "" ? undefined : `${trimmed(publicUrl)}${MCP_PATH}`;
}

/** The address of the metadata, for WWW-Authenticate's resource_metadata; none without issuers. */
export function metadataUrlOf(message: IncomingMessage, routes: Routes): string | undefined {
  if (routes.signIn?.issuers === undefined) return undefined;
  return `${baseOf(message, routes.settings.server)}${METADATA_PATH}`;
}

/** The route of the metadata, open to everyone, on a server with issuers (found in routes.ts). */
export const METADATA_ROUTE: Route = {
  scope: "open",
  methods: {
    GET: (message, response, routes) => {
      const issuers = routes.settings.auth.issuers ?? [];
      json(response, 200, {
        resource: `${baseOf(message, routes.settings.server)}${MCP_PATH}`,
        authorization_servers: issuers.slice(0, 1).map(({ issuer }) => issuer),
        // no scopes_supported: the scopes are the server's, mapped from a claim, not the issuer's
        bearer_methods_supported: ["header"],
        resource_name: routes.settings.branding.name,
      });
    },
  },
};
