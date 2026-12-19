// MCP over Streamable HTTP, as a fetch handler the REST server mounts at /mcp
// (docs/reference/mcp.md#over-http). No sessions: every POST gets a fresh McpServer with the
// tools of its caller, so the server keeps nothing between requests. The host reads and bounds
// the body, signs the caller in and binds the service to them before this runs; the checks of
// the Host and Origin headers against DNS rebinding are here, for the host to call first.
import {
  createMcpHandler,
  localhostAllowedHostnames,
  validateHostHeader,
  validateOriginHeader,
} from "@modelcontextprotocol/server";
import type { Envelope } from "../engine/index.ts";
import { mcpServerOf } from "./tools.ts";
import type { McpServerInfo, McpService } from "./service.ts";

/** Room for the JSON-RPC envelope around a request of limits.requestBytes. */
export const ENVELOPE_BYTES = 64 * 1024;

/**
 * Room for the levels and values of the JSON-RPC envelope around a request: the request sits in
 * params.arguments.request, three levels down, next to a few fields such as the method and _meta.
 * A batch of calls, which MCP no longer has, would count as one document.
 */
export const ENVELOPE: Envelope = { depth: 3, values: 32 };

/** What the host passes with each request: the caller's service and how the server presents. */
interface Bound {
  readonly service: McpService;
  readonly info: McpServerInfo;
}

/**
 * Why the Host or Origin of a request is refused, or undefined when both may pass. The Host must
 * be a loopback name or one of `hosts`, so a page that rebinds its name to this server cannot
 * reach it; an Origin, which only a browser sends, is refused unless its host is one of
 * `origins`. Ports are not compared: a host name is what a rebinding page controls.
 */
export function refusedHeaders(
  host: string | undefined,
  origin: string | undefined,
  { hosts, origins }: { hosts: readonly string[]; origins: readonly string[] },
): "host" | "origin" | undefined {
  if (!validateHostHeader(host, [...localhostAllowedHostnames(), ...hosts]).ok) return "host";
  if (!validateOriginHeader(origin, [...origins]).ok) return "origin";
  return undefined;
}

/**
 * The fetch handler of /mcp: answers one MCP request, already parsed from a body the host bounded,
 * with the tools of the service it is bound to. Both protocol generations are served: 2025-era
 * requests statelessly, 2026-07-28 requests as they come. `onerror` hears what the SDK refused, such
 * as a wrong protocol header; its message may quote the body.
 */
export function createMcpHttp(onerror: (error: Error) => void) {
  const handler = createMcpHandler(
    ({ authInfo }) => {
      const bound = authInfo?.extra?.["bound"] as Bound;
      return mcpServerOf(bound.service, bound.info);
    },
    // the SDK's diagnostics are dropped, so nothing of it reaches the log unasked; its refusals reach onerror
    { legacy: "stateless", onerror, logger: { debug: () => undefined, warn: () => undefined } },
  );
  return {
    /** The answer to `request`, whose parsed body is `body`, for the caller `bound` names. */
    fetch: (request: Request, body: unknown, bound: Bound) =>
      handler.fetch(request, {
        parsedBody: body,
        // pass-through context, never checked by the SDK: the host signed the caller in already
        authInfo: { token: "", clientId: "", scopes: [], extra: { bound } },
      }),
    close: () => handler.close(),
  };
}
