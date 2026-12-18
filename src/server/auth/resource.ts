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
const trimmed = (publicUrl: string) => publicUrl.replace(/\/+$/, "");

/**
 * The address callers reach the server at, for the links in its answers: server.publicUrl, else
 * the Host the request named.
 */
export function baseOf(message: IncomingMessage, { publicUrl }: ServerSettings): string {
  if (publicUrl !== "") return trimmed(publicUrl);
  return `http://${message.headers.host ?? "localhost"}`;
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
        scopes_supported: ["render"],
        bearer_methods_supported: ["header"],
        resource_name: routes.branding.name,
      });
    },
  },
};
