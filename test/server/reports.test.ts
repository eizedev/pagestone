// The reports of reports.dir on the REST server and its MCP endpoint (docs/concepts/reports.md):
// a request that names one prints what the whole request prints, on every route; the list; and
// the log, which names a report only when the server has it.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { startServer } from "../../src/server/start.ts";
import { CSV, LIST, monthly, NAMED, reportFolder, whole, without } from "../engine/reports/own.ts";
import { call, httpClient } from "../mcp/client.ts";
import { waitFor } from "../wait.ts";
import { fakeEngine, lineOf, linesOf, postJson, started, type Started } from "./helpers.ts";
import { until, type Status } from "./jobs-helpers.ts";

const JSON_LOG = { PAGESTONE_LOG_FORMAT: "json" };
const UNKNOWN = "SECRET-CALLER-NAME".toLowerCase();

let folder: ReturnType<typeof reportFolder>;
let running: Started;
/** The HTML of each print, in order. */
let printed: string[] = [];
before(async () => {
  folder = reportFolder({ "monthly-sla.json": monthly() });
  const engine = fakeEngine();
  const { print } = engine;
  engine.print = (html, job) => {
    printed.push(html);
    return print(html, job);
  };
  running = await started({ ...JSON_LOG, PAGESTONE_REPORTS_DIR: folder.dir }, engine);
});
after(async () => {
  await running.server.close();
  folder.remove();
});
beforeEach(() => {
  printed = [];
});

const post = (path: string, body: unknown) => postJson(running.server, path, body);
const url = (path: string) => new URL(path, running.server.url);

/** A request by name without its data, and that data as a part. */
function form(content = CSV, name = "sla"): FormData {
  const parts = new FormData();
  parts.set("request", JSON.stringify(without(NAMED, "data")));
  parts.set(name, new Blob([content]), "data.csv");
  return parts;
}

/** The errors of a problem's answer, each as its path and code. */
async function errorsOf(response: Response) {
  const body = (await response.json()) as { errors?: { path: string; code: string }[] };
  return body.errors?.map(({ path, code }) => [path, code]);
}

test("a render, a job and an upload by name print what the whole request prints", async () => {
  assert.equal((await post("/v1/render", whole())).status, 200);
  const named = await post("/v1/render", NAMED);
  assert.equal(named.status, 200, await named.clone().text());
  const uploaded = await fetch(url("/v1/render"), { method: "POST", body: form() });
  assert.equal(uploaded.status, 200, await uploaded.clone().text());
  const created = await fetch(url("/v1/jobs"), { method: "POST", body: form() });
  assert.equal(created.status, 202, await created.clone().text());
  const status = (await created.json()) as Status;
  assert.ok(!JSON.stringify(status).includes("monthly-sla"), "the name is for the log only");
  await until(running, status.id, "succeeded");
  assert.equal(printed.length, 4);
  assert.match(printed[0] ?? "", /SLA report for Example Ltd/);
  assert.equal(new Set(printed).size, 1, "every page is the same");
  // each line names the report, the whole request's none
  assert.equal((await lineOf(running, named)).report, "monthly-sla");
  assert.equal((await lineOf(running, created)).report, "monthly-sla");
  const job = await waitFor("the job's line", () =>
    linesOf(running).find((line) => line.event === "job" && line.jobId === status.id),
  );
  assert.equal(job.report, "monthly-sla");
  const [first] = linesOf(running).filter((line) => line.route === "POST /v1/render");
  assert.equal(first?.report, undefined);
});

test("the check takes a name, and a failed request still says on its line which report", async () => {
  const valid = await post("/v1/validate", NAMED);
  assert.deepEqual(await valid.json(), { valid: true });
  const refused = await post("/v1/validate", { ...NAMED, template: "invoice" });
  assert.deepEqual(await errorsOf(refused.clone()), [["/template", "report-field-fixed"]]);
  assert.equal((await lineOf(running, refused)).report, "monthly-sla");
  const empty = await fetch(url("/v1/validate"), {
    method: "POST",
    body: form("service,uptime\n"),
  });
  const problem = (await empty.clone().json()) as { code: string; detail: string };
  assert.equal(problem.code, "data-too-few-rows");
  assert.match(problem.detail, /Data set "sla"\./);
  assert.equal((await lineOf(running, empty)).report, "monthly-sla");
});

test("a part no data set of the report has is refused and not named", async () => {
  const parts = form();
  parts.set("customers", new Blob(["a\n1\n"]), "data.csv");
  const response = await fetch(url("/v1/render"), { method: "POST", body: parts });
  const text = await response.text();
  assert.equal(response.status, 422);
  assert.ok(!text.includes("customers"), text);
});

test("an unknown name is refused, and neither the answer nor the log repeats it", async () => {
  const response = await post("/v1/render", { ...NAMED, report: UNKNOWN });
  assert.deepEqual(await errorsOf(response.clone()), [["/report", "report-unknown"]]);
  assert.ok(!(await response.text()).includes(UNKNOWN));
  const line = await lineOf(running, response);
  assert.deepEqual([line.report, line.path, line.code], [undefined, "/report", "request-invalid"]);
  // also where the request fails before the name is looked at
  for (const change of [{ tokens: {} }, { sections: [] }, { values: 1 }]) {
    const refused = await post("/v1/render", { ...NAMED, report: UNKNOWN, ...change });
    assert.equal(refused.status, 422);
    assert.equal((await lineOf(running, refused)).report, undefined);
  }
  assert.ok(!running.stderr.includes(UNKNOWN));
});

test("the list is the page's, over REST and MCP, and MCP renders by name", async () => {
  const list = await fetch(url("/v1/reports"));
  assert.deepEqual(await list.json(), LIST);
  const client = await httpClient(url("/mcp"), "modern");
  try {
    assert.deepEqual((await call(client, "list_reports")).data, LIST);
    const from = linesOf(running).length;
    const rendered = await call(client, "render_report", { request: NAMED });
    assert.equal(rendered.isError, false, rendered.text);
    const job = await call(client, "start_job", { request: NAMED });
    assert.equal(job.isError, false, job.text);
    const unknown = await call(client, "validate_report", {
      request: { ...NAMED, report: UNKNOWN },
    });
    assert.equal(unknown.isError, true);
    const calls = await waitFor("three calls", () => {
      const found = linesOf(running).slice(from);
      const tools = found.filter((line) => line.tool !== undefined);
      return tools.length >= 3 && tools;
    });
    assert.deepEqual(
      calls.map(({ tool, report }) => [tool, report]),
      [
        ["render_report", "monthly-sla"],
        ["start_job", "monthly-sla"],
        ["validate_report", undefined],
      ],
    );
    assert.ok(!running.stderr.includes(UNKNOWN));
  } finally {
    await client.close();
  }
});

test("the started line names the reports, and a server without any has an empty list", async () => {
  const line = linesOf(running).find(({ msg }) => msg === "started");
  assert.equal(line?.reports, "monthly-sla");
  const plain = await started(JSON_LOG);
  try {
    const list = await fetch(new URL("/v1/reports", plain.server.url));
    assert.deepEqual(await list.json(), { reports: [] });
    const response = await postJson(plain.server, "/v1/render", NAMED);
    assert.deepEqual(await errorsOf(response), [["/report", "report-unknown"]]);
    assert.equal(linesOf(plain).find(({ msg }) => msg === "started")?.reports, "none");
  } finally {
    await plain.server.close();
  }
});

/** A folder with a good report and three broken ones: of the content, the syntax and the name. */
const mixedFolder = () =>
  reportFolder({
    "monthly-sla.json": monthly(),
    "gone.json": { ...monthly(), template: "gone", locale: { tag: "en-GB" } },
    "half.json": '{ "schemaVersion": 1,',
    "Upper.json": monthly(),
  });

test("starts beside broken reports, names each in the log, and prints the others", async () => {
  const folder = mixedFolder();
  const mixed = await started(
    { ...JSON_LOG, PAGESTONE_LOG_LEVEL: "error", PAGESTONE_REPORTS_DIR: folder.dir },
    fakeEngine(),
  );
  try {
    const lines = linesOf(mixed).filter(({ event }) => event === "report_broken");
    assert.deepEqual(
      lines.map(({ level, code, msg }) => [level, code, String(msg).split(":")[0]]),
      [
        ["error", "report-broken", "reports.dir, Upper.json"],
        ["error", "report-broken", "reports.dir, gone.json at /template"],
        ["error", "report-broken", "reports.dir, half.json"],
      ],
    );
    assert.ok(!JSON.stringify(linesOf(mixed)).includes(folder.dir));
    assert.equal(linesOf(mixed).find(({ msg }) => msg === "started")?.reports, "monthly-sla");
    for (const request of [NAMED, whole()]) {
      assert.equal((await postJson(mixed.server, "/v1/render", request)).status, 200);
    }
  } finally {
    await mixed.server.close();
    folder.remove();
  }
});

test("a broken report fails as such on every route, with what is wrong and where", async () => {
  const folder = mixedFolder();
  const mixed = await started({ ...JSON_LOG, PAGESTONE_REPORTS_DIR: folder.dir }, fakeEngine());
  try {
    for (const path of ["/v1/render", "/v1/validate", "/v1/jobs"]) {
      const response = await postJson(mixed.server, path, { ...NAMED, report: "gone" });
      assert.equal(response.status, 422, path);
      const { errors } = (await response.json()) as { errors: Record<string, string>[] };
      assert.deepEqual([errors[0]?.path, errors[0]?.code], ["/report", "report-broken"], path);
      assert.match(errors[0]?.message ?? "", /broken, at \/template of its file: No template/);
    }
    const half = await postJson(mixed.server, "/v1/render", { ...NAMED, report: "half" });
    assert.deepEqual(await errorsOf(half), [["/report", "report-broken"]]);
    const line = linesOf(mixed).find(({ report }) => report === "half");
    assert.equal(line?.code, "request-invalid");
  } finally {
    await mixed.server.close();
    folder.remove();
  }
});

test("does not start with a reports.dir that is missing, exit code 2", async () => {
  let stderr = "";
  const result = await startServer({
    env: { ...JSON_LOG, PAGESTONE_REPORTS_DIR: "/pagestone-no-such-folder" },
    stderr: { write: (text: string) => (stderr += text) },
    engine: fakeEngine(),
  });
  assert.equal(result, 2);
  assert.match(stderr, /reports\.dir: The folder does not exist\./);
});
