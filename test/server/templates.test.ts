// The operator's own templates on the REST server: read once at the start, named on the started
// line, picked by name in a render, and a template that cannot be used keeps the server from
// starting, with the template and its file named.
import assert from "node:assert/strict";
import { test } from "node:test";
import { startServer } from "../../src/server/start.ts";
import { QUARTERLY, templateFolder } from "../engine/templates/own.ts";
import { call, httpClient } from "../mcp/client.ts";
import { waitFor } from "../wait.ts";
import { fakeEngine, invoice, linesOf, postJson, started } from "./helpers.ts";

const JSON_LOG = { PAGESTONE_LOG_FORMAT: "json" };

test("a render takes a template of templates.dir by name, and the started line names it", async () => {
  const folder = templateFolder({ quarterly: QUARTERLY });
  const engine = fakeEngine();
  let printed = "";
  const print = engine.print;
  engine.print = (html, job) => {
    printed = html;
    return print(html, job);
  };
  try {
    const running = await started({ ...JSON_LOG, PAGESTONE_TEMPLATES_DIR: folder.dir }, engine);
    try {
      const response = await postJson(running.server, "/v1/render", {
        ...invoice(),
        template: "quarterly",
      });
      assert.equal(response.status, 200, await response.clone().text());
      // the example's stylesheet, so the page came from the operator's template
      assert.match(printed, /h1 \{ font-size: var\(--ps-font-size-h1\)/);
    } finally {
      await running.server.close();
    }
    const line = linesOf(running).find(({ msg }) => msg === "started");
    assert.equal(line?.templates, "quarterly");
  } finally {
    folder.remove();
  }
  const plain = await started(JSON_LOG);
  await plain.server.close();
  assert.equal(linesOf(plain).find(({ msg }) => msg === "started")?.templates, "none");
});

test("does not start with a template it cannot use, exit code 2", async () => {
  const folder = templateFolder({ report: QUARTERLY });
  try {
    let stderr = "";
    const result = await startServer({
      env: { ...JSON_LOG, PAGESTONE_TEMPLATES_DIR: folder.dir },
      stderr: { write: (text: string) => (stderr += text) },
      engine: fakeEngine(),
    });
    assert.equal(result, 2);
    const lines = stderr
      .trimEnd()
      .split("\n")
      .map((text) => JSON.parse(text) as { msg: string; code: string });
    assert.deepEqual(
      lines.map(({ code }) => code),
      ["settings-invalid", "settings-invalid"],
    );
    assert.match(lines[1]?.msg ?? "", /^templates\.dir, report: A built-in template/);
    assert.ok(!stderr.includes(folder.dir), stderr);
  } finally {
    folder.remove();
  }
});

test("validate, a job and MCP over HTTP take the same templates as a render", async () => {
  const folder = templateFolder({ quarterly: QUARTERLY });
  const running = await started({ ...JSON_LOG, PAGESTONE_TEMPLATES_DIR: folder.dir });
  try {
    const request = { ...invoice(), template: "quarterly" };
    const valid = await postJson(running.server, "/v1/validate", request);
    assert.equal(valid.status, 200, await valid.clone().text());
    const created = await postJson(running.server, "/v1/jobs", request);
    const url = new URL(created.headers.get("location") ?? "", running.server.url);
    const state = await waitFor("the job finished", async () => {
      const job = (await (await fetch(url)).json()) as { state: string };
      return job.state !== "queued" && job.state !== "running" && job.state;
    });
    assert.equal(state, "succeeded");
    const client = await httpClient(new URL("/mcp", running.server.url), "modern");
    try {
      const result = await call(client, "validate_report", { request });
      assert.deepEqual(result.data, { valid: true });
    } finally {
      await client.close();
    }
  } finally {
    await running.server.close();
    folder.remove();
  }
});
