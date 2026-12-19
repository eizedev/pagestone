// The OpenAPI document's part for what serves MCP clients (docs/reference/mcp.md): the endpoint,
// the download links of the PDFs its tools return, the resource's metadata on a server with
// issuers, and the start page. The endpoint takes JSON-RPC, which the MCP specification describes.
import { busyProblem, problem } from "../openapi-answers.ts";

/** The routes that need sign-in: the endpoint. */
export const MCP_PATHS = {
  "/mcp": {
    post: {
      operationId: "mcp",
      summary:
        "The MCP endpoint: one JSON-RPC message of the Model Context Protocol per request (Streamable HTTP, without sessions).",
      requestBody: {
        required: true,
        content: { "application/json": { schema: { type: "object" } } },
      },
      responses: {
        "200": {
          description: "The JSON-RPC answer.",
          content: { "application/json": { schema: { type: "object" } } },
        },
        "202": { description: "A notification, taken." },
        "413": problem("The body is over limits.requestBytes: request-too-large."),
        "429": busyProblem(
          "The endpoint holds as many requests as the server renders and lets wait: server-busy, with Retry-After.",
        ),
      },
    },
  },
};

/** A PDF answer. */
const PDF = {
  description: "The PDF, finished and checked.",
  content: { "application/pdf": { schema: { type: "string", format: "binary" } } },
};

/** The download links of the PDFs the tools return. */
const DOWNLOAD_PATHS = {
  "/v1/downloads/{key}": {
    get: {
      operationId: "getDownload",
      summary:
        "The PDF an MCP tool linked, by the key in its link, without a token. A key is valid for an hour, never past its job.",
      parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": PDF,
        "404": problem("The key is not valid, has expired, or its job was removed: job-not-found."),
      },
    },
  },
};

/** The resource's metadata, on a server with issuers. */
const METADATA_PATHS = {
  "/.well-known/oauth-protected-resource/mcp": {
    get: {
      operationId: "protectedResource",
      summary:
        "The metadata of the MCP endpoint as an OAuth protected resource (RFC 9728), with the first issuer.",
      responses: {
        "200": {
          description: "The metadata.",
          content: { "application/json": { schema: { type: "object" } } },
        },
      },
    },
  },
};

/** The start page, unless the operator turned it off. */
const START_PATHS = {
  "/": {
    get: {
      operationId: "startPage",
      summary: "The start page: what the service is, its MCP endpoint and its links.",
      responses: {
        "200": {
          description: "The page.",
          content: { "text/html": { schema: { type: "string" } } },
        },
      },
    },
  },
};

/** The open routes, with the metadata on a server with `issuers` and the start page if `startPage`. */
export const openMcpPaths = (issuers: boolean, startPage: boolean): object => ({
  ...DOWNLOAD_PATHS,
  ...(issuers ? METADATA_PATHS : {}),
  ...(startPage ? START_PATHS : {}),
});
