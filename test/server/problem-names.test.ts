// The operator's render.namesInProblems on the REST server: with it on, a problem's detail and the
// request's own errors name the column and the data set, on every route that answers a problem: a
// render, a job's status, MCP and a multipart body; the server's log lines
// still do not. Without it, nothing names them. The engine's cases are in
// test/engine/problem-names.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { call, httpClient } from "../mcp/client.ts";
import { postJson, started } from "./helpers.ts";
import { until } from "./jobs-helpers.ts";

const SET = "Nm4wQeSet";
const COLUMN = "Nm4wQeCol";

/** A request whose table sorts by `column` of the data set `set`, which the request may not have. */
const sorted = (column: string, set = SET) => ({
  schemaVersion: 1,
  report: {
    schemaVersion: 1,
    sections: [{ blocks: [{ type: "table", data: set, sort: [{ column }] }] }],
  },
  data: [{ name: SET, format: "csv", content: `${COLUMN}\n1\n` }],
});

interface Answer {
  readonly code: string;
  readonly detail: string;
  readonly errors?: readonly { readonly message: string }[];
}

test("with render.namesInProblems, problems name them and the log does not", async () => {
  const running = await started({ PAGESTONE_RENDER_NAMES_IN_PROBLEMS: "true" });
  try {
    const missing = await postJson(running.server, "/v1/validate", sorted(`${COLUMN}x`));
    const column = (await missing.json()) as Answer;
    assert.equal(column.code, "block-column-missing");
    assert.ok(column.detail.endsWith(` Column "${COLUMN}x", data set "${SET}".`), column.detail);
    const unknown = await postJson(running.server, "/v1/validate", sorted(COLUMN, `${SET}x`));
    const set = (await unknown.json()) as Answer;
    assert.equal(set.code, "request-invalid");
    assert.ok(set.errors?.[0]?.message.endsWith(` Data set "${SET}x".`), JSON.stringify(set));
    assert.ok(!running.stderr.includes("Nm4wQe"), running.stderr);
  } finally {
    await running.server.close();
  }
});

test("without the setting, the same problems name nothing on any route", async () => {
  const running = await started();
  try {
    for (const request of [sorted(`${COLUMN}x`), sorted(COLUMN, `${SET}x`)]) {
      const answer = await postJson(running.server, "/v1/validate", request);
      const text = await answer.text();
      assert.equal(answer.status, 422);
      assert.ok(!text.includes("Nm4wQe"), text);
    }
    const created = await postJson(running.server, "/v1/jobs", sorted(`${COLUMN}x`));
    const { id } = (await created.json()) as { id: string };
    const failed = await until(running, id, "failed");
    assert.ok(!JSON.stringify(failed).includes("Nm4wQe"), JSON.stringify(failed));
    const client = await httpClient(new URL("/mcp", running.server.url), "modern");
    try {
      const result = await call(client, "validate_report", { request: sorted(`${COLUMN}x`) });
      assert.ok(!JSON.stringify(result).includes("Nm4wQe"), result.text);
    } finally {
      await client.close();
    }
  } finally {
    await running.server.close();
  }
});

test("with the setting, a job, MCP and a multipart body name them too", async () => {
  const running = await started({ PAGESTONE_RENDER_NAMES_IN_PROBLEMS: "true" });
  const names = ` Column "${COLUMN}x", data set "${SET}".`;
  try {
    const created = await postJson(running.server, "/v1/jobs", sorted(`${COLUMN}x`));
    const { id } = (await created.json()) as { id: string };
    const failed: { problem?: Partial<Answer> } = await until(running, id, "failed");
    assert.ok(failed.problem?.detail?.endsWith(names), JSON.stringify(failed));

    const client = await httpClient(new URL("/mcp", running.server.url), "modern");
    try {
      const result = await call(client, "validate_report", { request: sorted(`${COLUMN}x`) });
      assert.ok(result.text.includes(names.trim()), result.text);
    } finally {
      await client.close();
    }

    const form = new FormData();
    form.append("request", new Blob([JSON.stringify(sorted(COLUMN))]), "request.json");
    form.append(SET, new Blob(["a\n1\n"]), "one.csv");
    form.append(SET, new Blob(["a\n2\n"]), "two.csv");
    const twice = await fetch(new URL("/v1/validate", running.server.url), {
      method: "POST",
      body: form,
    });
    const part = (await twice.json()) as Answer;
    assert.equal(part.detail, `A part is sent twice. Data set "${SET}".`);
    assert.ok(!running.stderr.includes("Nm4wQe"), running.stderr);
  } finally {
    await running.server.close();
  }
});
