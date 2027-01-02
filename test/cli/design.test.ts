// The operator's design and default template on the command line and in `pagestone mcp`
// (docs/concepts/design-tokens.md#the-order-of-the-designs): both print what the setting names, and
// a broken design refuses the print with every problem of its file.
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { accent, companyFolder, PLAIN } from "../engine/operator-design.ts";
import { call, clientOf } from "../mcp/client.ts";
import { BIN, pagestone, problem, scratch } from "./run.ts";

let work: ReturnType<typeof scratch>;
let company: ReturnType<typeof companyFolder>;
before(() => {
  work = scratch();
  company = companyFolder();
  writeFileSync(join(work.dir, "plain.json"), JSON.stringify(PLAIN));
});
after(() => {
  work.remove();
  company.remove();
});

const run = (args: string[], env: NodeJS.ProcessEnv = {}) =>
  pagestone(args, { cwd: work.dir, env: { PAGESTONE_DESIGN_FILE: company.design, ...env } });

test("render and validate refuse a broken design with every problem, and write no PDF", async () => {
  company.write("design", accent(2, 3, 0));
  for (const args of [
    ["validate", "plain.json", "--json"],
    ["render", "plain.json", "--json", "-o", "broken.pdf"],
  ]) {
    const result = await run(args);
    assert.equal(result.code, EXIT_CODES.input, result.stderr);
    const found = problem(result.stderr) as { code: string; settings?: { source: string }[] };
    assert.equal(found.code, "design-broken");
    assert.deepEqual(
      found.settings?.map(({ source }) => source),
      [0, 1].map(
        (n) => `design.file, design.json at /tokens/color/accent/$value/components/${String(n)}`,
      ),
    );
  }
  assert.ok(!existsSync(join(work.dir, "broken.pdf")));
  company.write("design", accent(1, 0, 0));
  const fixed = await run(["render", "plain.json", "-o", "fixed.pdf"]);
  assert.equal(fixed.code, EXIT_CODES.ok, fixed.stderr);
});

test("a default template no template has refuses every request, since each prints in its look", async () => {
  const env = { PAGESTONE_TEMPLATES_DEFAULT: "reprot" };
  const refused = await run(["validate", "plain.json", "--json"], env);
  assert.equal(refused.code, EXIT_CODES.input, refused.stderr);
  const { code, message } = problem(refused.stderr) as { code: string; message: string };
  assert.equal(code, "template-unknown");
  assert.match(message, /default template, reprot,/);
  writeFileSync(join(work.dir, "named.json"), JSON.stringify({ ...PLAIN, template: "sla" }));
  const named = await run(["validate", "named.json", "--json"], env);
  assert.equal((problem(named.stderr) as { code: string }).code, "template-unknown");
});

test("pagestone mcp names a broken design at its start and refuses each render with it", async () => {
  company.write("design", "{");
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [BIN, "mcp", "--output", work.dir],
    env: { PATH: process.env.PATH ?? "", PAGESTONE_DESIGN_FILE: company.design },
    stderr: "pipe",
  });
  let stderr = "";
  transport.stderr?.on("data", (data: Buffer) => (stderr += data.toString()));
  const client = clientOf("modern");
  await client.connect(transport);
  try {
    const answer = await call(client, "render_report", { request: PLAIN });
    assert.match(JSON.stringify(answer), /design-broken: The operator's design has a problem/);
    assert.match(stderr, /Warning: design\.file, design\.json: The file is not JSON/);
  } finally {
    await client.close();
  }
});
