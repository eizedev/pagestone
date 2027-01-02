// The operator's default template on the command line and in `pagestone mcp`
// (docs/concepts/templates.md#the-order-of-the-look): every report prints in its look, and a broken
// one refuses the print with every problem of its files. The settings its files had before are gone,
// each with what to do.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { PDFDocument, PDFName, PDFRawStream } from "@cantoo/pdf-lib";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { PNG } from "../engine/blocks/helpers.ts";
import { accent, companyFolder, COVERED, PLAIN } from "../engine/operator-design.ts";
import { templateFolder } from "../engine/templates/own.ts";
import { call, clientOf } from "../mcp/client.ts";
import { BIN, pagestone, problem, scratch } from "./run.ts";

let work: ReturnType<typeof scratch>;
let company: ReturnType<typeof companyFolder>;
before(() => {
  work = scratch();
  company = companyFolder();
  writeFileSync(join(work.dir, "plain.json"), JSON.stringify(PLAIN));
  writeFileSync(join(work.dir, "cover.json"), JSON.stringify(COVERED));
});
after(() => {
  work.remove();
  company.remove();
});

const run = (args: string[], env: NodeJS.ProcessEnv = {}) =>
  pagestone(args, { cwd: work.dir, env: { ...company.env, ...env } });

/** The images in a PDF: its streams of the subtype Image. */
async function imagesIn(file: string): Promise<number> {
  const pdf = await PDFDocument.load(readFileSync(join(work.dir, file)), { updateMetadata: false });
  return pdf.context
    .enumerateIndirectObjects()
    .filter(
      ([, object]) =>
        object instanceof PDFRawStream &&
        object.dict.get(PDFName.of("Subtype")) === PDFName.of("Image"),
    ).length;
}

test("the default template's logo stands on a cover that has none", async (t) => {
  const own = templateFolder({ acme: { "logo.png": Buffer.from(PNG, "base64") } });
  t.after(own.remove);
  const counts: number[] = [];
  for (const name of ["acme", "report"]) {
    const env = { PAGESTONE_TEMPLATES_DIR: own.dir, PAGESTONE_TEMPLATES_DEFAULT: name };
    const result = await run(["render", "cover.json", "-o", `${name}.pdf`], env);
    assert.equal(result.code, EXIT_CODES.ok, result.stderr);
    counts.push(await imagesIn(`${name}.pdf`));
  }
  assert.deepEqual(counts, [1, 0]);
});

test("render and validate refuse a broken default template with its problems, and write no PDF", async () => {
  company.write("design", accent(2, 3, 0));
  for (const args of [
    ["validate", "plain.json", "--json"],
    ["render", "plain.json", "--json", "-o", "broken.pdf"],
  ]) {
    const result = await run(args);
    assert.equal(result.code, EXIT_CODES.input, result.stderr);
    const found = problem(result.stderr) as { code: string; message: string };
    assert.equal(found.code, "template-broken");
    for (const channel of [0, 1]) {
      const place = `company/design.json at /tokens/color/accent/$value/components/${String(channel)}: `;
      assert.ok(found.message.includes(place), found.message);
    }
  }
  assert.ok(!existsSync(join(work.dir, "broken.pdf")));
  company.write("design", accent(1, 0, 0));
  const fixed = await run(["render", "plain.json", "-o", "fixed.pdf"]);
  assert.equal(fixed.code, EXIT_CODES.ok, fixed.stderr);
});

test("a broken logo refuses only the cover that shows it, also for a folder", async (t) => {
  const own = companyFolder();
  own.write("logo", "no picture");
  t.after(own.remove);
  const folder = ["--template", join(own.dir, "company")];
  for (const [args, env] of [
    [[], own.env],
    [folder, {}],
  ] as const) {
    const plain = await run(["validate", "plain.json", ...args], env);
    assert.equal(plain.code, EXIT_CODES.ok, plain.stderr);
    const cover = await run(["validate", "cover.json", ...args], env);
    assert.equal(cover.code, EXIT_CODES.input);
    assert.match(
      cover.stderr,
      /The logo of the template is broken, company\/logo\.svg: .* \(template-broken\)/,
    );
  }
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

test("pagestone mcp names a broken default template at its start and refuses each render", async () => {
  company.write("design", "{");
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [BIN, "mcp", "--output", work.dir],
    env: { PATH: process.env.PATH ?? "", ...company.env },
    stderr: "pipe",
  });
  let stderr = "";
  transport.stderr?.on("data", (data: Buffer) => (stderr += data.toString()));
  const client = clientOf("modern");
  await client.connect(transport);
  try {
    const answer = await call(client, "render_report", { request: PLAIN });
    assert.match(JSON.stringify(answer), /template-broken: .*default template, company, is broken/);
    assert.match(stderr, /Warning: templates\.dir, company\/design\.json: The file is not JSON/);
  } finally {
    await client.close();
    company.write("design", accent(1, 0, 0));
  }
});

test("every command stops at a setting that is gone, and says what to do", async () => {
  writeFileSync(join(work.dir, "old.json"), JSON.stringify({ design: { file: "acme.json" } }));
  for (const [args, env, moved] of [
    [["render", "plain.json"], { PAGESTONE_DESIGN_FILE: "acme.json" }, "design.json"],
    [["validate", "plain.json"], { PAGESTONE_BRANDING_LOGO: "acme.PNG" }, "logo.png"],
    [["templates"], { PAGESTONE_CONFIG: join(work.dir, "old.json") }, "design.json"],
    [["mcp"], { PAGESTONE_DESIGN_FILE: "acme.json" }, "design.json"],
  ] as const) {
    const { code, stderr } = await run([...args], env);
    assert.equal(code, EXIT_CODES.usage, stderr);
    assert.ok(stderr.includes(`Move the file to company/${moved} in the folder of`), stderr);
    assert.match(stderr, /set templates\.default to company/);
  }
});
