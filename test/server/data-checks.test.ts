// REST and MCP refuse a blank required value and too few rows alike, without a value of the data.
// The command line answers the same cases in test/cli/data-checks.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { INCOMPLETE, VALUE } from "../engine/data-check-cases.ts";
import { call, httpClient } from "../mcp/client.ts";
import { postJson, started } from "./helpers.ts";

test("REST and MCP refuse incomplete data with the same code, path and message", async () => {
  const running = await started();
  const client = await httpClient(new URL("/mcp", running.server.url), "modern");
  try {
    for (const { code, path, message, request } of INCOMPLETE) {
      for (const route of ["/v1/validate", "/v1/render"]) {
        const answer = await postJson(running.server, route, request);
        const problem = (await answer.json()) as { code: string; detail: string; path: string };
        assert.deepEqual(
          [answer.status, problem.code, problem.detail, problem.path],
          [422, code, message, path],
        );
        assert.ok(!JSON.stringify(problem).includes(VALUE), JSON.stringify(problem));
      }
      const tool = await call(client, "validate_report", { request });
      assert.ok(tool.isError);
      for (const part of [code, message, path]) assert.ok(tool.text.includes(part), tool.text);
      assert.ok(!JSON.stringify(tool).includes(VALUE), tool.text);
    }
    assert.ok(!running.stderr.includes(VALUE), running.stderr);
  } finally {
    await client.close();
    await running.server.close();
  }
});
