// A report's warnings on the REST server: /v1/render names them in headers, /v1/validate and a
// job's status in `warnings`, the log line by their codes, and the operator's render.failOn is a
// floor a request cannot lower.
import assert from "node:assert/strict";
import { test } from "node:test";
import { postJson, problemOf, started } from "./helpers.ts";
import { until } from "./jobs-helpers.ts";
import { call, httpClient } from "../mcp/client.ts";

/** A request whose pie has only slices of 0: it prints, with the warning pie-all-zero. */
const ZERO_PIE = {
  schemaVersion: 1,
  report: {
    schemaVersion: 1,
    sections: [{ blocks: [{ type: "chart", chart: "pie", data: "d", category: "k", value: "v" }] }],
  },
  data: [
    {
      name: "d",
      format: "csv",
      content: "k,v\na,0\nb,0\n",
      types: [{ column: "v", type: "number" }],
    },
  ],
};

const PATH = "/report/sections/0/blocks/0/value";

test("a render answers the PDF with the warnings in headers, and the log names their codes", async () => {
  const running = await started();
  try {
    const answer = await postJson(running.server, "/v1/render", ZERO_PIE);
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get("report-warnings-count"), "1");
    assert.equal(answer.headers.get("report-warnings"), `pie-all-zero;path="${PATH}"`);
    await answer.arrayBuffer();
    assert.match(running.stderr, /"warnings":"pie-all-zero"/);
    // a request without warnings has no such header
    const plain = await postJson(running.server, "/v1/render", {
      ...ZERO_PIE,
      data: [{ ...ZERO_PIE.data[0], content: "k,v\na,1\n" }],
    });
    assert.equal(plain.headers.get("report-warnings-count"), null);
    await plain.arrayBuffer();
  } finally {
    await running.server.close();
  }
});

test("validate and a job's status list the warnings with their links", async () => {
  const running = await started();
  try {
    const checked = await postJson(running.server, "/v1/validate", ZERO_PIE);
    const body = (await checked.json()) as { valid: boolean; warnings: { docs: string }[] };
    assert.equal(body.valid, true);
    assert.equal(body.warnings[0]?.docs, "https://pagestone.dev/reference/problems/#pie-all-zero");
    const created = await postJson(running.server, "/v1/jobs", ZERO_PIE);
    const { id } = (await created.json()) as { id: string };
    const done = (await until(running, id, "succeeded")) as { warnings?: { code: string }[] };
    assert.deepEqual(
      done.warnings?.map(({ code }) => code),
      ["pie-all-zero"],
    );
  } finally {
    await running.server.close();
  }
});

test("render.failOn warning fails the render with render-warnings; a request cannot lower it", async () => {
  const running = await started({ PAGESTONE_RENDER_FAIL_ON: "warning" });
  let prints = 0;
  running.engine.print = () => {
    prints += 1;
    return Promise.reject(new Error("no print on warnings"));
  };
  try {
    const answer = await postJson(running.server, "/v1/render", {
      ...ZERO_PIE,
      failOn: "critical",
    });
    const body = (await answer.clone().json()) as { warnings?: { code: string }[] };
    assert.deepEqual(await problemOf(answer), [422, "render-warnings"]);
    assert.deepEqual(
      body.warnings?.map(({ code }) => code),
      ["pie-all-zero"],
    );
    assert.equal(prints, 0);
  } finally {
    await running.server.close();
  }
});

test("a request may make the default stricter", async () => {
  const running = await started();
  try {
    const answer = await postJson(running.server, "/v1/validate", {
      ...ZERO_PIE,
      failOn: "warning",
    });
    assert.deepEqual(await problemOf(answer), [422, "render-warnings"]);
  } finally {
    await running.server.close();
  }
});

test("the MCP tools over HTTP log the warnings' codes and name them in get_job's text", async () => {
  const running = await started();
  try {
    const client = await httpClient(new URL("/mcp", running.server.url), "modern");
    const rendered = await call(client, "render_report", { request: ZERO_PIE });
    assert.match(rendered.text, /^Printed with 1 warning/);
    const lines = running.stderr
      .split("\n")
      .filter((line) => line.includes('"tool":"render_report"'));
    assert.match(lines.at(-1) ?? "", /"warnings":"pie-all-zero"/);
    const job = await call(client, "get_job", { jobId: String(rendered.data?.["jobId"]) });
    assert.match(job.text, /^Printed with 1 warning/);
    const strict = await call(client, "validate_report", {
      request: { ...ZERO_PIE, failOn: "warning" },
    });
    assert.equal(strict.isError, true);
    assert.match(strict.text, /^render-warnings: .+\n- pie-all-zero at /);
    await client.close();
  } finally {
    await running.server.close();
  }
});

test("over HTTP, validate_report leads with the warnings, and a job that stopped on them says so", async () => {
  const running = await started();
  try {
    const client = await httpClient(new URL("/mcp", running.server.url), "modern");
    const valid = await call(client, "validate_report", { request: ZERO_PIE });
    assert.equal(valid.isError, false);
    assert.match(valid.text, /^Valid, but it would print with 1 warning\./);
    const warnings = valid.data?.["warnings"] as { code: string }[] | undefined;
    assert.deepEqual(
      warnings?.map(({ code }) => code),
      ["pie-all-zero"],
    );
    const lines = running.stderr
      .split("\n")
      .filter((line) => line.includes('"tool":"validate_report"'));
    assert.match(lines.at(-1) ?? "", /"warnings":"pie-all-zero"/);
    const started = await call(client, "start_job", {
      request: { ...ZERO_PIE, failOn: "warning" },
    });
    const jobId = String(started.data?.["id"]);
    let job = await call(client, "get_job", { jobId });
    for (let tries = 0; tries < 200 && job.data?.["state"] !== "failed"; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      job = await call(client, "get_job", { jobId });
    }
    assert.equal(job.isError, false);
    assert.match(
      job.text,
      /^The job stopped on 1 warning and printed nothing\..*\n- pie-all-zero at /,
    );
    await client.close();
  } finally {
    await running.server.close();
  }
});
