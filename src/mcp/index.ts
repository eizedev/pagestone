// The MCP server as a library: the tools over a service the host passes in, for cli (stdio) and
// server (HTTP). It imports only the engine and the SDK (eslint.config.js checks it).
export { createMcpHttp, ENVELOPE, ENVELOPE_BYTES, refusedHeaders } from "./http.ts";
export { checkRequest } from "./request.ts";
export { endpointScopes, isTool, mcpServerOf } from "./tools.ts";
export { validity } from "./service.ts";
export type {
  JobStatus,
  McpJobs,
  McpServerInfo,
  McpService,
  McpUploads,
  Outcome,
  ReportsWanted,
  StoredPdf,
  ToolProblem,
  Validity,
} from "./service.ts";
