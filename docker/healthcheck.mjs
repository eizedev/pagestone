// The container's health check (docker/Dockerfile): whether the REST server takes renders, as
// GET /readyz says, on the port PAGESTONE_SERVER_PORT names, else 8080. The image has no curl, so
// Node.js asks. It exits 0 when ready, else 1, within the check's timeout.
// Node.js globals; this file stands outside the TypeScript project
/* global AbortSignal, fetch, process */
const port = process.env.PAGESTONE_SERVER_PORT?.trim() || "8080";
try {
  const response = await fetch(`http://127.0.0.1:${port}/readyz`, {
    signal: AbortSignal.timeout(4000),
  });
  process.exitCode = response.ok ? 0 : 1;
} catch {
  process.exitCode = 1;
}
