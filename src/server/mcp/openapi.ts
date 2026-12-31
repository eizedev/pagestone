// The OpenAPI document's part for what serves MCP clients (docs/reference/mcp.md): the endpoint,
// the download links of the PDFs its tools return, the resource's metadata on a server with
// issuers, and the start page. The endpoint takes JSON-RPC, which the MCP specification describes.
import {
  inPath,
  busyProblem,
  jsonAnswer,
  jsonBody,
  PDF,
  operation,
  problem,
} from "../openapi-answers.ts";

/** The routes that need sign-in: the endpoint. */
export const MCP_PATHS = {
  "/mcp": {
    post: {
      operationId: "mcp",
      summary:
        "The MCP endpoint: one JSON-RPC message of the Model Context Protocol per request (Streamable HTTP, without sessions).",
      requestBody: jsonBody({ type: "object" }),
      responses: {
        "200": jsonAnswer("The JSON-RPC answer.", { type: "object" }),
        "202": { description: "A notification, taken." },
        "413": problem("The body is over limits.requestBytes: request-too-large."),
        "429": busyProblem(
          "The endpoint holds as many requests as the server renders and lets wait: server-busy, with Retry-After.",
        ),
      },
    },
  },
};

/** The download links of the PDFs the tools return. */
const DOWNLOAD_PATHS = {
  "/v1/downloads/{key}": {
    get: operation(
      "getDownload",
      "The PDF an MCP tool linked, by the key in its link, without a token. A key is valid for an hour, never past its job.",
      [inPath("key")],
      {
        "200": PDF,
        "404": problem("The key is not valid, has expired, or its job was removed: job-not-found."),
      },
    ),
  },
};

/** The resource's metadata, on a server with issuers. */
const METADATA_PATHS = {
  "/.well-known/oauth-protected-resource/mcp": {
    get: operation(
      "protectedResource",
      "The metadata of the MCP endpoint as an OAuth protected resource (RFC 9728), with the first issuer.",
      [],
      {
        "200": jsonAnswer("The metadata.", { type: "object" }),
      },
    ),
  },
};

/** The start page, unless the operator turned it off. */
const START_PATHS = {
  "/": {
    get: operation(
      "startPage",
      "The start page: what the service is, its MCP endpoint and its links.",
      [],
      {
        "200": {
          description: "The page.",
          content: { "text/html": { schema: { type: "string" } } },
        },
      },
    ),
  },
};

/** The open routes, with the metadata on a server with `issuers` and the start page if `startPage`. */
export const openMcpPaths = (issuers: boolean, startPage: boolean): object => ({
  ...DOWNLOAD_PATHS,
  ...(issuers ? METADATA_PATHS : {}),
  ...(startPage ? START_PATHS : {}),
});
