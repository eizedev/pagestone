// The operator's own templates on the command line: render and validate offer the templates of
// templates.dir beside the built-in ones, a broken one stops only the requests that name it, and
// `reports` names every broken one.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { QUARTERLY, templateFolder } from "../engine/templates/own.ts";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { call, clientOf } from "../mcp/client.ts";
import { BIN, pagestone, problem, REQUEST, scratch, SERVICES_CSV } from "./run.ts";

let work: ReturnType<typeof scratch>;
let templates: ReturnType<typeof templateFolder>;
const args = ["--data", "services=services.csv", "--json"];
const request = (template: string) => JSON.stringify({ ...REQUEST, template });
before(() => {
  work = scratch();
  writeFileSync(join(work.dir, "services.csv"), SERVICES_CSV);
  templates = templateFolder({ quarterly: QUARTERLY });
});
after(() => {
  work.remove();
  templates.remove();
});

test("render and validate take a template of templates.dir by its name", async () => {
  const env = { PAGESTONE_TEMPLATES_DIR: templates.dir };
  const stdin = request("quarterly");
  const valid = await pagestone(["validate", ...args], { stdin, env, cwd: work.dir });
  assert.equal(valid.code, EXIT_CODES.ok, valid.stderr);
  const output = join(work.dir, "quarterly.pdf");
  const rendered = await pagestone(["render", ...args, "--output", output], {
    stdin,
    env,
    cwd: work.dir,
  });
  assert.equal(rendered.code, EXIT_CODES.ok, rendered.stderr);
  assert.equal(readFileSync(output).subarray(0, 5).toString("latin1"), "%PDF-");
});

test("a name the operator does not offer lists the templates on offer, their own among them", async () => {
  const env = { PAGESTONE_TEMPLATES_DIR: templates.dir };
  const result = await pagestone(["validate", ...args], {
    stdin: request("monthly"),
    env,
    cwd: work.dir,
  });
  assert.equal(problem(result.stderr).code, "template-unknown", result.stderr);
  assert.match(String(problem(result.stderr).message), /report, .*quarterly/);
});

test("beside a broken template the others print, and reports names it and fails", async () => {
  const broken = templateFolder({ quarterly: QUARTERLY, notes: { ...QUARTERLY, "notes.md": "x" } });
  const run = (command: string[], stdin = "") =>
    pagestone(command, {
      stdin,
      env: { PAGESTONE_TEMPLATES_DIR: broken.dir },
      cwd: work.dir,
    });
  try {
    const output = join(work.dir, "beside.pdf");
    const good = await run(["render", ...args, "--output", output], request("quarterly"));
    assert.equal(good.code, EXIT_CODES.ok, good.stderr);
    assert.equal(readFileSync(output).subarray(0, 5).toString("latin1"), "%PDF-");
    const named = await run(["validate", ...args], request("notes"));
    assert.equal(named.code, EXIT_CODES.input);
    assert.equal(problem(named.stderr).code, "template-broken");
    assert.match(String(problem(named.stderr).message), /notes\/notes\.md: A template holds only/);
    const listed = await run(["reports"]);
    assert.equal(listed.code, EXIT_CODES.input);
    assert.match(listed.stderr, /1 template is broken and cannot be used\. \(template-broken\)/);
    assert.match(listed.stderr, /^ {2}templates\.dir, notes\/notes\.md: A template holds only/m);
    assert.ok(!listed.stderr.includes(broken.dir), listed.stderr);
  } finally {
    broken.remove();
  }
});

test("pagestone mcp takes a template of templates.dir by its name", async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [BIN, "mcp", "--output", work.dir],
    env: { PATH: process.env["PATH"] ?? "", PAGESTONE_TEMPLATES_DIR: templates.dir },
    stderr: "pipe",
  });
  const client = clientOf("modern");
  await client.connect(transport);
  try {
    const data = [{ name: "services", format: "csv", content: SERVICES_CSV }];
    const request = { ...REQUEST, data, template: "quarterly" };
    assert.deepEqual((await call(client, "validate_report", { request })).data, { valid: true });
    const unknown = await call(client, "validate_report", {
      request: { ...request, template: "x" },
    });
    assert.equal(unknown.data?.["code"], "template-unknown");
  } finally {
    await client.close();
  }
});
