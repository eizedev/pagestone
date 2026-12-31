// The operator's own templates on the REST server: read once at the start, named on the started
// line, picked by name in a render, and broken ones stop only the requests that use them, with each
// named in the log.
import assert from "node:assert/strict";
import { test } from "node:test";
import { startServer } from "../../src/server/start.ts";
import { QUARTERLY, templateFolder } from "../engine/templates/own.ts";
import { monthly, NAMED, reportFolder } from "../engine/reports/own.ts";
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

/** The server of a good template and two broken ones, with a report that uses a broken one. */
async function mixed() {
  const manifest = (QUARTERLY["template.json"] ?? "").replace("1.0.0", "1.0");
  const templates = templateFolder({
    quarterly: QUARTERLY,
    monthly: { ...QUARTERLY, "template.json": manifest },
    report: QUARTERLY,
  });
  const reports = reportFolder({ "sla.json": { ...monthly(), template: "monthly" } });
  const env = {
    ...JSON_LOG,
    PAGESTONE_LOG_LEVEL: "error",
    PAGESTONE_TEMPLATES_DIR: templates.dir,
    PAGESTONE_REPORTS_DIR: reports.dir,
  };
  const running = await started(env, fakeEngine());
  return {
    running,
    dir: templates.dir,
    close: async () => {
      await running.server.close();
      templates.remove();
      reports.remove();
    },
  };
}

test("starts beside broken templates, names each in the log, and prints with the others", async () => {
  const { running, dir, close } = await mixed();
  try {
    const lines = linesOf(running).filter(({ event }) => event === "template_broken");
    assert.deepEqual(
      lines.map(({ level, code, msg }) => [level, code, String(msg).split(":")[0]]),
      [
        ["error", "template-broken", "templates.dir, monthly/template.json"],
        ["error", "template-broken", "templates.dir, report"],
      ],
    );
    assert.ok(!JSON.stringify(linesOf(running)).includes(dir));
    assert.equal(linesOf(running).find(({ msg }) => msg === "started")?.templates, "quarterly");
    // the built-in template keeps its name
    for (const template of ["quarterly", "report", undefined]) {
      const request = { ...invoice(), template };
      assert.equal((await postJson(running.server, "/v1/render", request)).status, 200, template);
    }
  } finally {
    await close();
  }
});

test("a broken template fails as such, also through a report on the server", async () => {
  const { running, close } = await mixed();
  try {
    for (const request of [
      { ...invoice(), template: "monthly" },
      { ...NAMED, report: "sla" },
    ]) {
      for (const path of ["/v1/render", "/v1/validate"]) {
        const response = await postJson(running.server, path, request);
        assert.equal(response.status, 422, path);
        const problem = (await response.json()) as { code: string; detail: string };
        assert.equal(problem.code, "template-broken");
        assert.match(problem.detail, /monthly\/template\.json: Its version is major\.minor\.patch/);
      }
    }
  } finally {
    await close();
  }
});

test("does not start with a templates.dir that is missing, exit code 2", async () => {
  let stderr = "";
  const result = await startServer({
    env: { ...JSON_LOG, PAGESTONE_TEMPLATES_DIR: "/pagestone-no-such-folder" },
    stderr: { write: (text: string) => (stderr += text) },
    engine: fakeEngine(),
  });
  assert.equal(result, 2);
  assert.match(stderr, /templates\.dir: The folder does not exist\./);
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
