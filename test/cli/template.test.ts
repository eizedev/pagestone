// pagestone template new and template example: each writes a template as a folder, says what its
// files are and what to run next, and never writes into a folder that is there.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { nextCommand, shellWord } from "../../src/cli/name.ts";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import {
  builtinTemplates,
  NEW_TEMPLATE,
  TEMPLATE_EXAMPLES,
  templateFile,
} from "../../src/engine/index.ts";
import { inFolder, namesPagestone, pagestone, problem } from "./run.ts";

const source = (name: string, file: string) =>
  readFileSync(new URL(`../../examples/${templateFile(name, file)}`, import.meta.url));

const NAMES = TEMPLATE_EXAMPLES.map(({ name }) => name);

test("template new writes the smallest template under its name, and names the next command", async () => {
  await inFolder(async (cwd) => {
    const written = await pagestone(["template", "new", "acme"], { cwd });
    assert.equal(written.code, EXIT_CODES.ok, written.stderr);
    assert.deepEqual(readdirSync(join(cwd, "acme")).sort(), Object.keys(NEW_TEMPLATE).sort());
    for (const file of Object.keys(NEW_TEMPLATE)) {
      assert.deepEqual(readFileSync(join(cwd, "acme", file)), source("new", file), file);
    }
    const text = written.stdout.toString();
    assert.match(text, /^ {2}acme\/logo\.svg +a placeholder/m);
    assert.match(text, /^ {2}pagestone template preview acme$/m);
  });
});

test("--dir takes another folder and makes it, and --json names the files and the next command", async () => {
  await inFolder(async (cwd) => {
    const args = ["template", "new", "acme", "--dir", "my templates/", "--json"];
    const { stdout } = await pagestone(args, { cwd });
    assert.deepEqual(JSON.parse(stdout.toString()), {
      template: "my templates/acme",
      files: ["my templates/acme/design.json", "my templates/acme/logo.svg"],
      next: `pagestone template preview ${String(shellWord("my templates/acme"))}`,
    });
    assert.ok(existsSync(join(cwd, "my templates", "acme", "design.json")));
  });
});

test("a name no template can have, or a built-in one's, is wrong usage and writes nothing", async () => {
  await inFolder(async (cwd) => {
    const names = [...Object.keys(builtinTemplates()), "Acme", "../acme", "a/b", ".", ""];
    for (const args of [...names.map((name) => [name]), [], ["a", "b"], ["a", "--dir", ""]]) {
      const refused = await pagestone(["template", "new", ...args, "--json"], { cwd });
      assert.equal(refused.code, EXIT_CODES.usage, args.join(" "));
      assert.ok(problem(refused.stderr).hint);
    }
    assert.deepEqual(readdirSync(cwd), []);
  });
});

test("without a name, template example writes the company; each other one by its name, with its base", async () => {
  await inFolder(async (cwd) => {
    for (const { name, files, extends: base } of TEMPLATE_EXAMPLES) {
      const args = name === NAMES[0] ? [] : [name];
      const { code, stderr } = await pagestone(["template", "example", ...args, "--dir", name], {
        cwd,
      });
      assert.equal(code, EXIT_CODES.ok, stderr);
      const wanted = [name, ...(base === undefined ? [] : [base])].sort();
      assert.deepEqual(readdirSync(join(cwd, name)).sort(), wanted);
      for (const file of Object.keys(files)) {
        assert.deepEqual(readFileSync(join(cwd, name, name, file)), source(name, file), file);
      }
    }
  });
});

test("a base that is there stays as it is, and the command says so", async () => {
  await inFolder(async (cwd) => {
    mkdirSync(join(cwd, "company"));
    writeFileSync(join(cwd, "company", "design.json"), "mine");
    const { code, stdout } = await pagestone(["template", "example", "customer"], { cwd });
    assert.equal(code, EXIT_CODES.ok);
    assert.match(stdout.toString(), /^It extends company, which was there and stays as it is\.$/m);
    assert.deepEqual(readdirSync(join(cwd, "company")), ["design.json"]);
    assert.equal(readFileSync(join(cwd, "company", "design.json"), "utf8"), "mine");
  });
});

test("a base's name taken by something that is no template stops the command, and nothing is written", async () => {
  await inFolder(async (cwd) => {
    const refusedWith = async () => {
      const refused = await pagestone(["template", "example", "customer", "--json"], { cwd });
      assert.equal(refused.code, EXIT_CODES.file);
      assert.match(
        problem(refused.stderr).message ?? "",
        /^customer extends company, .* no template/,
      );
      assert.deepEqual(readdirSync(cwd), ["company"]);
    };
    mkdirSync(join(cwd, "company"));
    await refusedWith();
    rmSync(join(cwd, "company"), { recursive: true });
    writeFileSync(join(cwd, "company"), "a file");
    await refusedWith();
  });
});

test("a folder in a command to type is one word, in which a shell runs nothing", () => {
  const nasty = 'we$(touch gone)`id`\'s \\ "x"; folder/acme';
  if (process.platform !== "win32") {
    const typed = `printf %s ${String(shellWord(nasty))}`;
    assert.equal(execFileSync("/bin/sh", ["-c", typed], { encoding: "utf8" }), nasty);
  }
  assert.equal(shellWord("templates/acme", "linux"), "templates/acme");
  assert.equal(shellWord("a\\b", "linux"), "'a\\b'");
  assert.equal(shellWord("C:\\a\\acme", "win32"), "C:\\a\\acme");
  assert.equal(shellWord("C:\\my files", "win32"), '"C:\\my files"');
  assert.equal(shellWord("it's here", "win32"), '"it\'s here"');
  assert.equal(shellWord("R&D 100%", "win32"), '"R&D 100%"');
  for (const quoted of ["$", "`", "\u2019", "\u201c"]) {
    assert.equal(shellWord(`a${quoted}b`, "win32"), undefined);
  }
  const { command, line } = nextCommand("pagestone template check", "R&D $5", "win32");
  assert.equal(command, undefined);
  assert.match(line, /check, followed by this folder in the quotes of your shell: R&D \$5$/);
});

test("a folder that is there is never written into, and a file in its place neither", async () => {
  await inFolder(async (cwd) => {
    mkdirSync(join(cwd, "acme"));
    writeFileSync(join(cwd, "customer"), "mine");
    for (const args of [
      ["new", "acme"],
      ["example", "customer"],
    ]) {
      const refused = await pagestone(["template", ...args, "--json"], { cwd });
      assert.equal(refused.code, EXIT_CODES.file);
      assert.equal(problem(refused.stderr).code, "file-exists");
    }
    assert.deepEqual(readdirSync(cwd).sort(), ["acme", "customer"]);
    assert.deepEqual(readdirSync(join(cwd, "acme")), []);
  });
});

test("--list names every example template and writes nothing; an unknown name lists them", async () => {
  await inFolder(async (cwd) => {
    const text = (await pagestone(["template", "example", "--list"], { cwd })).stdout.toString();
    for (const name of NAMES) assert.match(text, new RegExp(`^ {2}${name} `, "m"));
    const json = await pagestone(["template", "example", "--list", "--json"], { cwd });
    const { templates } = JSON.parse(json.stdout.toString()) as { templates: { name: string }[] };
    assert.deepEqual(
      templates.map(({ name }) => name),
      NAMES,
    );
    for (const args of [["nope"], ["__proto__"], ["company", "colors"], ["--list", "company"]]) {
      const refused = await pagestone(["template", "example", ...args, "--json"], { cwd });
      assert.equal(refused.code, EXIT_CODES.usage, args.join(" "));
    }
    const unknown = problem(
      (await pagestone(["template", "example", "x", "--json"], { cwd })).stderr,
    );
    for (const name of NAMES) assert.ok(unknown.hint?.includes(name), name);
    assert.deepEqual(readdirSync(cwd), []);
  });
});

test("template alone is wrong usage, and its help names its commands", async () => {
  for (const args of [["template"], ["template", "nope"]]) {
    assert.equal((await pagestone(args)).code, EXIT_CODES.usage);
  }
  const help = (await pagestone(["template", "--help"])).stdout.toString();
  for (const command of ["new", "example", "preview", "check"])
    assert.match(help, new RegExp(`^ {2}${command} `, "m"));
});

test("under another name, neither the output nor a written file names Pagestone", async () => {
  await inFolder(async (cwd) => {
    const env = {
      PAGESTONE_BRANDING_NAME: "Acme Reports",
      PAGESTONE_BRANDING_SCHEMA_BASE_URL: "https://reports.example/schemas/",
    };
    for (const args of [["--help"], ["new", "a"], ["new", "--help"], ["example", "--help"]]) {
      const { stdout } = await pagestone(["template", ...args], { cwd, env });
      assert.ok(!namesPagestone(stdout.toString()), stdout.toString());
    }
    for (const name of NAMES.filter((each) => each !== "company")) {
      const { stdout } = await pagestone(["template", "example", name], { cwd, env });
      assert.ok(!namesPagestone(stdout.toString()), stdout.toString());
    }
    for (const entry of readdirSync(cwd, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const text = readFileSync(join(entry.parentPath, entry.name), "utf8");
      assert.ok(!namesPagestone(text), entry.name);
    }
  });
});
