// The operator's render.namesInProblems on the REST server: with it on, a problem's detail and the
// request's own errors name the column and the data set; the server's log lines still do not.
// Without it, nothing names them. The engine's cases are in test/engine/problem-names.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { postJson, started } from "./helpers.ts";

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

test("without the setting, the same problems name nothing", async () => {
  const running = await started();
  try {
    for (const request of [sorted(`${COLUMN}x`), sorted(COLUMN, `${SET}x`)]) {
      const answer = await postJson(running.server, "/v1/validate", request);
      const text = await answer.text();
      assert.equal(answer.status, 422);
      assert.ok(!text.includes("Nm4wQe"), text);
    }
  } finally {
    await running.server.close();
  }
});
