// The templates on the command line: the list of `pagestone templates`, and --template with a name or
// the path of a folder (docs/concepts/templates.md#try-a-folder).
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { accent, logoOf, PLAIN } from "../engine/operator-design.ts";
import { CSV, monthly, reportFolder } from "../engine/reports/own.ts";
import { templateFolder } from "../engine/templates/own.ts";
import { pagestone, problem, scratch } from "./run.ts";

let work: ReturnType<typeof scratch>;
let folder: ReturnType<typeof templateFolder>;
before(() => {
  work = scratch();
  writeFileSync(join(work.dir, "plain.json"), JSON.stringify(PLAIN));
  folder = templateFolder({
    company: { "design.json": JSON.stringify(accent(1, 0, 0)), "logo.svg": logoOf(10) },
    customer: { "template.json": '{"extends":"company","description":"One customer"}' },
  });
});
after(() => {
  work.remove();
  folder.remove();
});

const run = (args: string[], env: Record<string, string> = {}) =>
  pagestone(args, { cwd: work.dir, env });
const listed = ({ stdout }: { stdout: Buffer }) => stdout.toString("utf8");
const own = () => ({ PAGESTONE_TEMPLATES_DIR: folder.dir });

test("templates lists each with what it extends, as text and as JSON", async () => {
  const text = await run(["templates"], { ...own(), PAGESTONE_TEMPLATES_DEFAULT: "company" });
  assert.equal(text.code, EXIT_CODES.ok, text.stderr);
  assert.match(listed(text), /^report \(built in\): A plain report/m);
  assert.match(listed(text), /^company \(your own, extends report, the default\)$/m);
  assert.match(listed(text), /^customer \(your own, extends company\): One customer$/m);
  const json = await run(["templates", "--json"], own());
  const { templates } = JSON.parse(listed(json)) as { templates: object[] };
  assert.deepEqual(templates.at(-1), {
    name: "customer",
    description: "One customer",
    builtin: false,
    extends: "company",
  });
});

test("templates names every problem of a broken one after the list, and fails", async (t) => {
  const broken = templateFolder({ company: { "design.json": "{", "logo.svg": "no" } });
  t.after(broken.remove);
  const result = await run(["templates", "--json"], { PAGESTONE_TEMPLATES_DIR: broken.dir });
  assert.equal(result.code, EXIT_CODES.input, result.stderr);
  const { code, settings } = problem(result.stderr) as { code: string; settings: object[] };
  assert.deepEqual([code, settings.length], ["template-broken", 2]);
});

test("--template takes a name, or a folder without any setting, and wins over the request", async () => {
  writeFileSync(join(work.dir, "other.json"), JSON.stringify({ ...PLAIN, template: "nobody" }));
  const pdfs: Buffer[] = [];
  for (const [given, env] of [
    ["customer", own()],
    [join(folder.dir, "customer"), {}],
  ] as const) {
    const result = await run(["render", "other.json", "--template", given, "-o", "x.pdf"], env);
    assert.equal(result.code, EXIT_CODES.ok, result.stderr);
    pdfs.push(readFileSync(join(work.dir, "x.pdf")));
  }
  assert.equal(pdfs[0]?.length, pdfs[1]?.length);
});

test("--template prints a report on the server with another template than its own", async (t) => {
  const reports = reportFolder({ "monthly-sla.json": { ...monthly(), template: "invoice" } });
  writeFileSync(join(work.dir, "sla.csv"), CSV);
  t.after(reports.remove);
  const values = ["--value", "customer=A", "--value", "status=met", "--data", "sla=sla.csv"];
  const env = { PAGESTONE_REPORTS_DIR: reports.dir };
  const unknown = await run(
    ["validate", "--report", "monthly-sla", ...values, "--template", "nobody", "--json"],
    env,
  );
  assert.equal((problem(unknown.stderr) as { code: string }).code, "template-unknown");
  const other = await run(
    ["validate", "--report", "monthly-sla", ...values, "--template", "sla"],
    env,
  );
  assert.equal(other.code, EXIT_CODES.ok, other.stderr);
});

test("a folder that is missing, is no template or is broken is named as it was given", async (t) => {
  const wrong = templateFolder({ empty: { "notes.txt": "" }, broken: { "design.json": "{" } });
  t.after(wrong.remove);
  for (const [given, code, message] of [
    ["./missing", "file-not-found", /The folder \.\/missing of --template does not exist/],
    [join(wrong.dir, "empty"), "template-broken", /holds none of a template's files/],
    [join(wrong.dir, "broken"), "template-broken", /broken\/design\.json: The file is not JSON/],
  ] as const) {
    const result = await run(["validate", "plain.json", "--template", given, "--json"]);
    const found = problem(result.stderr) as { code: string; message: string };
    assert.equal(found.code, code);
    assert.match(found.message, message);
  }
});
