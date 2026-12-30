// The reports of reports.dir on the command line (docs/reference/cli.md#a-report-by-its-name):
// the list, `--report` in place of a request, and the same reports for `pagestone mcp`.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { CSV, LIST, monthly, NAMED, reportFolder } from "../engine/reports/own.ts";
import { call, clientOf } from "../mcp/client.ts";
import { BIN, pagestone, problem, scratch } from "./run.ts";

let work: ReturnType<typeof scratch>;
let folder: ReturnType<typeof reportFolder>;
before(() => {
  work = scratch();
  writeFileSync(join(work.dir, "sla.csv"), CSV);
  folder = reportFolder({ "monthly-sla.json": monthly() });
});
after(() => {
  work.remove();
  folder.remove();
});

const run = (args: string[], stdin?: string) =>
  pagestone(args, {
    cwd: work.dir,
    env: { PAGESTONE_REPORTS_DIR: folder.dir },
    ...(stdin === undefined ? {} : { stdin }),
  });
const FILLED = [
  "--value",
  "customer=Example Ltd",
  "--value",
  "status=met",
  "--data",
  "sla=sla.csv",
];

test("render and validate take a report by its name, with its values and data", async () => {
  const named = ["--report", "monthly-sla", ...FILLED];
  const valid = await run(["validate", ...named]);
  assert.equal(valid.code, EXIT_CODES.ok, valid.stderr);
  const rendered = await run(["render", ...named, "--output", "sla.pdf"]);
  assert.equal(rendered.code, EXIT_CODES.ok, rendered.stderr);
  const pdf = readFileSync(join(work.dir, "sla.pdf"));
  assert.equal(pdf.subarray(0, 5).toString("latin1"), "%PDF-");
});

test("a request from a file or standard input names a report too", async () => {
  const result = await run(["validate"], JSON.stringify(NAMED));
  assert.equal(result.code, EXIT_CODES.ok, result.stderr);
});

test("--report beside a request is wrong usage", async () => {
  for (const request of ["request.json", "-"]) {
    const result = await run([
      "render",
      request,
      "--report",
      "monthly-sla",
      "-o",
      "x.pdf",
      "--json",
    ]);
    assert.equal(result.code, EXIT_CODES.usage, result.stderr);
    assert.match(String(problem(result.stderr).message), /not both/);
  }
});

test("a name the folder does not have, and a missing value, fail with their codes", async () => {
  const unknown = await run(["validate", "--report", "gone", "--json"]);
  assert.equal(unknown.code, EXIT_CODES.input);
  const errorsOf = (stderr: string) =>
    (JSON.parse(stderr) as { errors?: { code: string }[] }).errors?.map(({ code }) => code);
  assert.deepEqual(errorsOf(unknown.stderr), ["report-unknown"]);
  assert.match(
    String(problem(unknown.stderr).message),
    /^The request for the report "gone" is not a valid render request\.$/,
  );
  const missing = await run(["validate", "--report", "monthly-sla", "--json", ...FILLED.slice(2)]);
  assert.deepEqual(errorsOf(missing.stderr), ["value-missing"]);
});

test("reports lists them for a reader and as JSON, and says when there are none", async () => {
  const json = await run(["reports", "--json"]);
  assert.deepEqual(JSON.parse(json.stdout.toString()), LIST);
  const text = (await run(["reports"])).stdout.toString();
  assert.match(text, /^monthly-sla: Availability per service for one month\.$/m);
  assert.match(text, /--value status=<one of met, missed> {2}Whether the target was met/);
  assert.match(text, /--data sla=<file> {2}csv, at least 1 row$/m);
  assert.match(text, /uptime: number, required/);
  assert.match(
    text,
    /^Print one: .* with a --value for each value and a --data for each data set\.$/m,
  );
  const none = await pagestone(["reports"], { cwd: work.dir });
  assert.equal(none.code, EXIT_CODES.ok);
  assert.match(none.stdout.toString(), /There are no reports/);
});

test("beside a broken report the others print, and reports names it and fails", async () => {
  const mixed = reportFolder({ "monthly-sla.json": monthly(), "half.json": "{", "none.json": {} });
  const beside = (args: string[]) =>
    pagestone(args, { cwd: work.dir, env: { PAGESTONE_REPORTS_DIR: mixed.dir } });
  try {
    const good = await beside(["validate", "--report", "monthly-sla", ...FILLED]);
    assert.equal(good.code, EXIT_CODES.ok, good.stderr);
    const text = await beside(["reports"]);
    assert.equal(text.code, EXIT_CODES.input);
    assert.match(text.stdout.toString(), /^monthly-sla: /);
    assert.match(text.stderr, /2 reports are broken and cannot be used\. \(report-broken\)/);
    assert.match(text.stderr, /^ {2}reports\.dir, half\.json: The file is not JSON/m);
    assert.match(text.stderr, /^ {2}reports\.dir, none\.json at \/report: /m);
    const json = await beside(["reports", "--json"]);
    assert.deepEqual(JSON.parse(json.stdout.toString()), LIST);
    assert.equal(problem(json.stderr).code, "report-broken");
    const named = await beside(["validate", "--report", "half", "--json"]);
    assert.equal(named.code, EXIT_CODES.input);
    assert.match(named.stderr, /"code":"report-broken"/);
  } finally {
    mixed.remove();
  }
});

test("pagestone mcp lists the reports and checks a request by name", async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [BIN, "mcp", "--output", work.dir],
    env: { PATH: process.env["PATH"] ?? "", PAGESTONE_REPORTS_DIR: folder.dir },
    stderr: "pipe",
  });
  const client = clientOf("modern");
  await client.connect(transport);
  try {
    assert.deepEqual((await call(client, "list_reports")).data, LIST);
    const checked = await call(client, "validate_report", { request: NAMED });
    assert.deepEqual(checked.data, { valid: true });
  } finally {
    await client.close();
  }
});
