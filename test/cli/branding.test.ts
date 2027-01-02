// The command line under an operator's own name, as people run it: with the branding variables set,
// no help, message, error or PDF names Pagestone or links its site (decision 0002). The command
// stays `pagestone`, and a message that says what to type names it. test/repository/branding.test.ts
// checks the texts of the code itself; this checks what reaches the reader.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { PDFDocument } from "@cantoo/pdf-lib";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { DEFAULT_BRANDING } from "../../src/engine/index.ts";
import {
  namesPagestone as named,
  pagestone,
  problem,
  REQUEST,
  scratch,
  SERVICES_CSV,
} from "./run.ts";

/** An operator who replaces the name and switches off the links to Pagestone's site. */
const NEUTRAL = {
  PAGESTONE_BRANDING_NAME: "Acme Reports",
  PAGESTONE_BRANDING_DOCS_URL: "none",
  PAGESTONE_BRANDING_SUPPORT: "none",
};

/** A request validation refuses in several places, each with its hint from the schemas. */
const INVALID = {
  $schema: 1,
  schemaVersion: 1,
  locale: { language: "xx-u-co-phonebk" },
  report: {
    schemaVersion: 1,
    sections: [{ blocks: [{ type: "text", format: "rst", content: "x" }, { type: "chart" }] }],
  },
  extra: true,
};

let work: ReturnType<typeof scratch>;
before(() => {
  work = scratch();
  writeFileSync(join(work.dir, "request.json"), JSON.stringify(REQUEST));
  writeFileSync(join(work.dir, "invalid.json"), JSON.stringify(INVALID));
  writeFileSync(join(work.dir, "services.csv"), SERVICES_CSV);
});
after(() => {
  work.remove();
});

test("under another name, the help of every command shows the name and no link to Pagestone's site", async () => {
  for (const args of [
    ["--help"],
    [],
    ...["render", "validate", "install-browser"].map((c) => [c, "--help"]),
  ]) {
    const result = await pagestone(args, { env: NEUTRAL });
    const help = result.stdout.toString() + result.stderr;
    assert.match(help, /Usage: Acme Reports/, args.join(" "));
    assert.ok(!named(help), help);
  }
  // the plan of the installer, which downloads nothing
  const plan = await pagestone(["install-browser", "--dry-run"], { env: NEUTRAL });
  assert.equal(plan.code, EXIT_CODES.ok, plan.stderr);
  assert.match(plan.stdout.toString(), /^Acme Reports installs the print browser/);
  assert.ok(!named(plan.stdout.toString() + plan.stderr), plan.stdout.toString());
});

test("under another name, usage errors and every validation error, as text and as JSON, do not name Pagestone", async () => {
  const runs = [
    ["print"],
    ["render", "--bogus"],
    ["validate", "invalid.json"],
    ["validate", "invalid.json", "--json"],
    ["validate", "missing.json"],
  ];
  for (const args of runs) {
    const result = await pagestone(args, { cwd: work.dir, env: NEUTRAL });
    assert.notEqual(result.code, EXIT_CODES.ok, args.join(" "));
    assert.ok(!named(result.stderr), result.stderr);
  }
  const errors =
    problem((await pagestone(runs[3] ?? [], { cwd: work.dir, env: NEUTRAL })).stderr).errors ?? [];
  assert.ok(errors.length >= 4, JSON.stringify(errors));
});

test("under another name, a hint that says what to type names the command, and the message the name", async () => {
  const unknown = await pagestone(["print"], { env: NEUTRAL });
  assert.equal(unknown.code, EXIT_CODES.usage);
  assert.match(unknown.stderr, /^Acme Reports: .*\n.*Run "pagestone --help" for the commands\.$/m);
  const option = await pagestone(["render", "--bogus"], { env: NEUTRAL });
  assert.match(option.stderr, /^Run "pagestone render --help" for the options\.$/m);
  // the check of every test here lets only the command pass, not the name or its site
  assert.deepEqual(
    [named(unknown.stderr), named("Pagestone"), named("pagestone.dev")],
    [false, true, true],
  );
});

test("under another name, a browser that does not start names the command to install it, and no docs link", async () => {
  const env = { ...NEUTRAL, PLAYWRIGHT_BROWSERS_PATH: join(work.dir, "no-browsers") };
  const args = ["render", "request.json", "--data", "services=services.csv"];
  const text = await pagestone(args, { cwd: work.dir, env });
  assert.equal(text.code, EXIT_CODES.engine, text.stderr);
  assert.match(text.stderr, /^Acme Reports: .*\(browser-missing\)$/m);
  assert.match(text.stderr, /^- run "pagestone install-browser" once$/m);
  // the hint names the folder the operator chose, here a temporary one with "pagestone" in its name
  assert.ok(!named(text.stderr.replaceAll(work.dir, "<work>")), text.stderr);
  const json = problem((await pagestone([...args, "--json"], { cwd: work.dir, env })).stderr);
  assert.equal((json as { docs?: string }).docs, undefined);
});

test("under another name, the PDF names the operator as its producer", async () => {
  const output = join(work.dir, "acme.pdf");
  const args = ["render", "request.json", "--data", "services=services.csv", "-o", output];
  const result = await pagestone(args, { cwd: work.dir, env: NEUTRAL });
  assert.equal(result.code, EXIT_CODES.ok, result.stderr);
  // read through pdf-lib: the metadata strings are hex-encoded UTF-16, so the bytes would not show them
  const pdf = await PDFDocument.load(readFileSync(output), { updateMetadata: false });
  assert.equal(pdf.getProducer(), "Acme Reports");
  const fields = [
    pdf.getTitle(),
    pdf.getAuthor(),
    pdf.getSubject(),
    pdf.getKeywords(),
    pdf.getCreator(),
  ];
  assert.deepEqual(fields, ["Services", undefined, undefined, undefined, undefined]);
});

test("without settings, the help links the docs and the issue tracker, and the PDF says Pagestone", async () => {
  const help = (await pagestone(["--help"])).stdout.toString();
  const lines = help.split("\n");
  assert.ok(lines.includes(`Docs: ${DEFAULT_BRANDING.docsUrl ?? ""}reference/cli/`), help);
  assert.ok(lines.includes(DEFAULT_BRANDING.support ?? ""), help);
  const output = join(work.dir, "default.pdf");
  const args = ["render", "request.json", "--data", "services=services.csv", "-o", output];
  assert.equal((await pagestone(args, { cwd: work.dir })).code, EXIT_CODES.ok);
  const pdf = await PDFDocument.load(readFileSync(output), { updateMetadata: false });
  assert.equal(pdf.getProducer(), "Pagestone");
});

test("a browser that is not installed links its code's entry under the docs base", async () => {
  const env = {
    PAGESTONE_BRANDING_DOCS_URL: "https://intranet.example/reports/",
    PLAYWRIGHT_BROWSERS_PATH: join(work.dir, "no-browsers"),
  };
  const args = ["render", "request.json", "--data", "services=services.csv"];
  const text = await pagestone(args, { cwd: work.dir, env });
  assert.match(
    text.stderr,
    /^See https:\/\/intranet\.example\/reports\/reference\/problems\/#browser-missing$/m,
  );
});

test("PAGESTONE_CLI_NAME wins over the branding name in the command line", async () => {
  const env = { ...NEUTRAL, PAGESTONE_CLI_NAME: "acme" };
  assert.match((await pagestone(["--help"], { env })).stdout.toString(), /^Usage: acme /);
});

test("a branding value that cannot be used is a wrong setting that names its variable", async () => {
  const env = { PAGESTONE_BRANDING_DOCS_URL: "docs.example" };
  const result = await pagestone(["validate", "missing.json", "--json"], { cwd: work.dir, env });
  assert.equal(result.code, EXIT_CODES.usage);
  const found = problem(result.stderr) as { code: string; settings?: { source: string }[] };
  assert.equal(found.code, "settings-invalid");
  assert.deepEqual(
    found.settings?.map(({ source }) => source),
    ["PAGESTONE_BRANDING_DOCS_URL"],
  );
});

test("a wrong branding value is reported under a valid branding name, and the help shows the defaults for it", async () => {
  const env = {
    PAGESTONE_BRANDING_NAME: "Acme Reports",
    PAGESTONE_BRANDING_DOCS_URL: "docs.example",
  };
  const result = await pagestone(["validate", "missing.json"], { cwd: work.dir, env });
  assert.equal(result.code, EXIT_CODES.usage);
  assert.match(result.stderr, /^Acme Reports: .*\(settings-invalid\)$/m);
  // an invalid name itself falls back to the command
  const bad = await pagestone(["validate", "missing.json"], {
    cwd: work.dir,
    env: { PAGESTONE_BRANDING_NAME: "a\u0007b" },
  });
  assert.match(bad.stderr, /^pagestone: .*\(settings-invalid\)$/m);
  // the help does not read the settings: it shows the valid name and the default docs link, which
  // is none under another name
  const help = await pagestone(["--help"], { env });
  assert.equal(help.code, EXIT_CODES.ok, help.stderr);
  assert.match(help.stdout.toString(), /^Usage: Acme Reports /);
  assert.doesNotMatch(help.stdout.toString(), /Docs:|pagestone\.dev|eizedev\/pagestone\/issues/);
});

test("the branding of the configuration file applies, PAGESTONE_CONFIG's before --config is read and --config's after", async () => {
  const config = (name: string, file: string) => {
    writeFileSync(join(work.dir, file), JSON.stringify({ branding: { name, docsUrl: null } }));
    return join(work.dir, file);
  };
  const env = { PAGESTONE_CONFIG: config("Env Reports", "env-config.json") };
  const help = await pagestone(["--help"], { env });
  assert.match(help.stdout.toString(), /^Usage: Env Reports /);
  assert.doesNotMatch(help.stdout.toString(), /pagestone\.dev/);
  // a command that reads --config reports under that file's name
  const args = ["validate", "missing.json", "--config", config("Flag Reports", "flag.json")];
  const run = await pagestone(args, { cwd: work.dir, env });
  assert.match(run.stderr, /^Flag Reports: /m);
  // also when a setting of that file is wrong: its valid name stands in front of the problem
  const wrong = join(work.dir, "wrong.json");
  writeFileSync(wrong, JSON.stringify({ branding: { name: "Flag Reports", docsUrl: "x" } }));
  const refused = await pagestone(["validate", "missing.json", "--config", wrong], {
    cwd: work.dir,
  });
  assert.match(refused.stderr, /^Flag Reports: .*\(settings-invalid\)$/m);
});
