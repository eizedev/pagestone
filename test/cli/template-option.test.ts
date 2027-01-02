// Which template a name on the command line means, for --template of render and validate and for
// template check and preview: a folder here, one of templates.dir or a built-in one.
import assert from "node:assert/strict";
import { mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { accent, PLAIN } from "../engine/operator-design.ts";
import { inFolder, pagestone } from "./run.ts";

/** A folder that holds the template acme, a broken one of that name in server/, and a request. */
async function twoOfAName(cwd: string) {
  const made = await pagestone(["template", "new", "acme"], { cwd });
  assert.equal(made.code, EXIT_CODES.ok, made.stderr);
  const server = join(cwd, "server");
  mkdirSync(join(server, "acme"), { recursive: true });
  writeFileSync(join(server, "acme", "design.json"), "{");
  writeFileSync(join(cwd, "request.json"), JSON.stringify(PLAIN));
  const env = { PAGESTONE_TEMPLATES_DIR: server };
  return { server, run: (...args: string[]) => pagestone(args, { cwd, env }) };
}

test("a template's folder here wins over the same name on offer, and each command says what it read", async () => {
  await inFolder(async (cwd) => {
    const { run } = await twoOfAName(cwd);
    const here = `Template: ${join(cwd, "acme")}\n`;
    for (const given of ["acme", "./acme"]) {
      for (const command of ["check", "preview"]) {
        const { code, stdout, stderr } = await run("template", command, given);
        assert.equal(code, EXIT_CODES.ok, stderr);
        assert.ok(stdout.toString().includes(here), stdout.toString());
      }
      for (const args of [["validate"], ["render", "-o", "x.pdf"]]) {
        const { code, stderr } = await run(...args, "request.json", "--template", given);
        assert.equal(code, EXIT_CODES.ok, stderr);
        assert.equal(stderr, here);
      }
    }
    // with --json, standard output stays JSON or the PDF, and no folder wins without a word
    for (const args of [["validate"], ["render", "-o", "x.pdf"]]) {
      const json = (given: string) => run(...args, "request.json", "--template", given, "--json");
      const { stdout, stderr } = await json("acme");
      assert.deepEqual(JSON.parse(stderr), { template: "acme", folder: join(cwd, "acme") });
      if (args[0] === "validate") assert.deepEqual(JSON.parse(stdout.toString()), { valid: true });
      assert.equal((await json("./acme")).stderr, "");
    }
  });
});

test("a folder of templates.dir is read as the server reads it, links included", async () => {
  await inFolder(async (cwd) => {
    const { server, run } = await twoOfAName(cwd);
    rmSync(join(server, "acme"), { recursive: true });
    mkdirSync(join(server, ".data"));
    renameSync(join(cwd, "acme"), join(server, ".data", "acme"));
    symlinkSync(join(".data", "acme"), join(server, "acme"));
    mkdirSync(join(server, "customer"));
    writeFileSync(join(server, "customer", "template.json"), '{ "extends": "acme" }');
    symlinkSync(join(server, "customer"), join(cwd, "customer"));
    const env = { PAGESTONE_TEMPLATES_DIR: server };
    const inServer = (...args: string[]) => pagestone(args, { cwd: server, env });
    for (const given of ["customer", "./customer", "acme", "./acme"]) {
      const { code, stdout, stderr } = await inServer("template", "check", given);
      assert.equal(code, EXIT_CODES.ok, stderr);
      assert.ok(stdout.toString().includes(`Template: ${join(server, given)}\n`));
      assert.doesNotMatch(stdout.toString(), /For a server/);
    }
    const printed = ["../request.json", "--template", "customer", "--json"];
    assert.equal((await inServer("validate", ...printed)).stderr, "");
    for (const given of ["server/customer", "customer"]) {
      const { code, stderr } = await run("validate", "request.json", "--template", given);
      assert.equal(code, EXIT_CODES.ok, stderr);
    }
    // elsewhere, a base that is a link stays refused
    mkdirSync(join(cwd, "apart"));
    renameSync(join(server, "customer"), join(cwd, "apart", "customer"));
    symlinkSync(join(server, "acme"), join(cwd, "apart", "acme"));
    const apart = await run("template", "check", "apart/customer");
    assert.equal(apart.code, EXIT_CODES.input);
    assert.match(apart.stderr, /It is a link/);
  });
});

test("a folder that is no template, or has the name of a built-in one, does not count", async () => {
  await inFolder(async (cwd) => {
    const { server, run } = await twoOfAName(cwd);
    rmSync(join(cwd, "acme"), { recursive: true });
    mkdirSync(join(cwd, "acme"));
    mkdirSync(join(cwd, "report"));
    const onServer = await run("template", "check", "acme");
    assert.equal(onServer.code, EXIT_CODES.input);
    assert.ok(onServer.stderr.includes(join(server, "acme")), onServer.stderr);
    const builtin = (await run("template", "check", "report")).stdout.toString();
    assert.match(builtin, /^Template: report, built in$/m);
    assert.doesNotMatch(builtin, /copy the folder/);
    // nor does one with a built-in template's name, which no other may have
    writeFileSync(join(cwd, "report", "design.json"), "{");
    for (const command of ["check", "preview"]) {
      const { code, stdout } = await run("template", command, "report");
      assert.equal(code, EXIT_CODES.ok);
      assert.match(stdout.toString(), /^Template: report, built in$/m);
    }
    for (const args of [["validate"], ["render", "-o", "x.pdf"]]) {
      const { code, stderr } = await run(...args, "request.json", "--template", "report");
      assert.equal(code, EXIT_CODES.ok, stderr);
      assert.equal(stderr, "Template: report, built in\n");
    }
  });
});

test("a template sent in the request is checked as a folder is, and --template takes its place", async () => {
  await inFolder(async (cwd) => {
    const validate = async (template: unknown, ...args: string[]) => {
      writeFileSync(join(cwd, "sent.json"), JSON.stringify({ ...PLAIN, template }));
      return pagestone(["validate", "sent.json", ...args], { cwd });
    };
    const good = await validate({ extends: "sla", design: accent(1, 0, 0) });
    assert.equal(good.code, EXIT_CODES.ok, good.stderr);
    const wrong = { extends: "nobody", design: accent(1, 0, 0) };
    const refused = await validate(wrong);
    assert.equal(refused.code, EXIT_CODES.input);
    assert.match(refused.stderr, /\/template\/extends: No template of this name/);
    const other = await validate(wrong, "--template", "report");
    assert.equal(other.code, EXIT_CODES.ok, other.stderr);
  });
});
