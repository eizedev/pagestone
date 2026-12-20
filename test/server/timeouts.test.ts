// What a caller over MCP reads when a call runs past limits.jobTimeoutMs (src/server/timeouts.ts).
// The REST routes' hints are tested beside their wait in concurrency.test.ts and jobs.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { call, httpClient } from "../mcp/client.ts";
import { invoice, postJson, started, TYPICAL_RENDER_MS } from "./helpers.ts";
import { holdPrints } from "./jobs-helpers.ts";

test("a call past limits.jobTimeoutMs names it, and a render the way to start_job", async () => {
  // a job holds the slot past the time limit of a call that waits behind it, which is admitted,
  // as one render ahead and a mean render fit
  const limit = 2 * TYPICAL_RENDER_MS + 500;
  const running = await started({ PAGESTONE_LIMITS_JOB_TIMEOUT_MS: String(limit) });
  const held = holdPrints(running.engine);
  const client = await httpClient(new URL("/mcp", running.server.url), "legacy");
  try {
    assert.equal((await postJson(running.server, "/v1/jobs", invoice())).status, 202);
    await held.printing();
    const hints = {
      render_report:
        "Render a smaller report, or ask the operator to raise limits.jobTimeoutMs. Or start it with start_job: a job renders without a waiting call, within jobs.timeoutMs.",
      // a check has no job to go to
      validate_report: "Check a smaller report, or ask the operator to raise limits.jobTimeoutMs.",
    };
    for (const [tool, hint] of Object.entries(hints)) {
      const late = await call(client, tool, { request: invoice() });
      assert.ok(late.data, late.text);
      assert.deepEqual([late.data["code"], late.data["hint"]], ["job-timeout", hint], tool);
    }
    held.finish();
  } finally {
    await client.close();
    await running.server.close();
  }
});
