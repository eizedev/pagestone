// The MCP endpoint of the REST server as a model's host meets it: a real client over Streamable
// HTTP in both protocol generations, the tools with the jobs, the PDF's link, a tool's errors, and
// the checks that run before the sign-in: Host, Origin, the methods without sessions and a
// browser's visit.
import assert from "node:assert/strict";
import { request } from "node:http";
import { after, before, describe, test } from "node:test";
import { call, ERAS, httpClient, type Era } from "../mcp/client.ts";
import { waitFor } from "../wait.ts";
import { invoice, started, type Started } from "./helpers.ts";

let running: Started;
before(async () => {
  running = await started();
});
after(async () => {
  await running.server.close();
});

/** Every tool of the endpoint, by name. */
const TOOLS = [
  "cancel_job",
  "get_job",
  "get_schema",
  "list_reports",
  "list_templates",
  "render_report",
  "start_job",
  "validate_report",
];

const endpoint = () => new URL("/mcp", running.server.url);

for (const era of Object.keys(ERAS) as Era[]) {
  test(`takes named values, and tells the model which one is missing, ${era}`, async () => {
    const client = await httpClient(endpoint(), era);
    const heading = { type: "heading", text: "{{customer}}" };
    const report = {
      schemaVersion: 1,
      values: [{ name: "customer", type: "text" }],
      sections: [{ blocks: [heading] }],
    };
    const validate = (values: object) =>
      call(client, "validate_report", { request: { schemaVersion: 1, values, report } });
    assert.equal((await validate({ customer: "A" })).isError, false);
    const missing = await validate({});
    assert.equal(missing.isError, true);
    assert.match(missing.text, /"path":"\/values\/customer".*"code":"value-missing"/);
    await client.close();
  });
}

for (const era of Object.keys(ERAS) as Era[]) {
  describe(`the tools over HTTP, ${era}`, () => {
    test("lists every tool, the jobs too", async () => {
      const client = await httpClient(endpoint(), era);
      const { tools } = await client.listTools();
      assert.deepEqual(tools.map((tool) => tool.name).sort(), TOOLS);
      await client.close();
    });

    test("renders and links the PDF as a finished job's result", async () => {
      const client = await httpClient(endpoint(), era);
      const result = await call(client, "render_report", { request: invoice() });
      assert.equal(result.isError, false, result.text);
      const uri = String(result.data?.["uri"]);
      assert.match(uri, /\/v1\/downloads\/[\w-]{43}$/);
      assert.deepEqual(
        result.links.map((link) => link.uri),
        [uri],
      );
      const pdf = await fetch(uri);
      assert.equal(pdf.status, 200);
      await client.close();
    });

    test("starts a job, asks for it and removes it", async () => {
      const client = await httpClient(endpoint(), era);
      assert.doesNotMatch(client.getInstructions() ?? "", /no job tools/);
      const startedJob = await call(client, "start_job", { request: invoice() });
      assert.equal(startedJob.isError, false, startedJob.text);
      // every tool names a job jobId, in its result as in its input
      assert.equal(Object.hasOwn(startedJob.data ?? {}, "id"), false, startedJob.text);
      const jobId = String(startedJob.data?.["jobId"]);
      assert.match(jobId, /^[\w-]{22}$/);
      const byId = await call(client, "get_job", { id: jobId });
      assert.equal(byId.isError, true, "only jobId names a job");
      const state = await waitFor("the job finished", async () => {
        const now = String((await call(client, "get_job", { jobId })).data?.["state"]);
        return now !== "queued" && now !== "running" && now;
      });
      assert.equal(state, "succeeded");
      const removed = await call(client, "cancel_job", { jobId });
      assert.deepEqual(removed.data, { jobId, done: "removed" }, removed.text);
      const gone = await call(client, "get_job", { jobId });
      assert.equal(gone.data?.["code"], "job-not-found");
      await client.close();
    });
  });
}

for (const era of Object.keys(ERAS) as Era[]) {
  test(`writes no process warning, a log line that is no JSON, ${era}`, async () => {
    const warnings: string[] = [];
    const note = (warning: Error) => warnings.push(`${warning.name}: ${warning.message}`);
    process.on("warning", note);
    try {
      const client = await httpClient(endpoint(), era);
      await client.listTools();
      await call(client, "get_schema", { document: "request" });
      // a streamed answer of a render, and the PDF it links
      const rendered = await call(client, "render_report", { request: invoice() });
      assert.equal((await fetch(String(rendered.data?.["uri"]))).status, 200);
      await client.close();
    } finally {
      process.off("warning", note);
    }
    assert.deepEqual(warnings, []);
  });
}

for (const era of Object.keys(ERAS) as Era[]) {
  describe(`a tool's errors over HTTP, ${era}`, () => {
    test("answers arguments the input schema refuses as REST answers a request the schemas refuse", async () => {
      const client = await httpClient(endpoint(), era);
      const byId = await call(client, "get_job", { id: "x" });
      assert.equal(byId.isError, true);
      assert.equal(byId.data?.["code"], "request-invalid", byId.text);
      assert.equal(byId.data["status"], 422);
      const errors = byId.data["errors"] as { path: string; code: string }[];
      assert.deepEqual(errors.map(({ path, code }) => `${path} ${code}`).sort(), [
        "/id additionalProperties",
        "/jobId required",
      ]);
      // a tool the server does not offer is refused by the protocol, before any tool runs
      await assert.rejects(call(client, "nope"), { code: -32602 });
      await client.close();
    });
  });
}

describe("the endpoint before the sign-in", () => {
  test("refuses a foreign Host and any Origin", async () => {
    // fetch sets the Host itself; a page that rebinds its name sends its own
    const status = await new Promise((resolve, reject) => {
      const sent = request(endpoint(), { method: "POST", headers: { host: "attacker.example" } });
      sent.on("response", (answer) => {
        answer.resume();
        resolve(answer.statusCode);
      });
      sent.on("error", reject);
      sent.end("{}");
    });
    assert.equal(status, 403);
    const page = await fetch(endpoint(), {
      method: "POST",
      headers: { origin: "https://attacker.example", "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(page.status, 403);
    assert.equal(((await page.json()) as { code: string }).code, "origin-refused");
  });

  test("answers GET and DELETE of a client with 405, and sends a browser to the start page", async () => {
    for (const method of ["GET", "DELETE"]) {
      const answer = await fetch(endpoint(), { method, headers: { accept: "text/event-stream" } });
      assert.equal(answer.status, 405, method);
      assert.equal(answer.headers.get("allow"), "POST");
    }
    const browser = await fetch(endpoint(), {
      headers: { accept: "text/html,application/xhtml+xml" },
      redirect: "manual",
    });
    assert.equal(browser.status, 302);
    assert.equal(browser.headers.get("location"), "/");
  });
});
