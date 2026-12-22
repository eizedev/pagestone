// The command line as people run it: help and usage, the display name in help and messages, and
// validate with its exit codes and errors as text or JSON on standard error. render.test.ts has
// the rest.
import assert from "node:assert/strict";
import { readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, suite, test } from "node:test";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { BIN, namesPagestone, pagestone, problem, REQUEST, scratch, SERVICES_CSV } from "./run.ts";

const posix = process.platform !== "win32";

let work: ReturnType<typeof scratch>;
before(() => {
  work = scratch();
  writeFileSync(join(work.dir, "request.json"), JSON.stringify(REQUEST));
  writeFileSync(join(work.dir, "services.csv"), SERVICES_CSV);
});
after(() => {
  work.remove();
});

suite("help and usage", () => {
  test("--help shows the commands; each command has its own help", async () => {
    const overview = await pagestone(["--help"]);
    assert.equal(overview.code, EXIT_CODES.ok);
    assert.match(overview.stdout.toString(), /render[\s\S]*validate/);
    for (const command of ["render", "validate"]) {
      const help = await pagestone([command, "--help"]);
      assert.equal(help.code, EXIT_CODES.ok);
      assert.match(help.stdout.toString(), new RegExp(`Usage: pagestone ${command}`));
    }
  });

  test("no command, an unknown command, an unknown option and two requests are wrong usage", async () => {
    const none = await pagestone([]);
    assert.equal(none.code, EXIT_CODES.usage);
    assert.equal(none.stdout.length, 0);
    for (const args of [["print"], ["render", "--bogus"], ["validate", "a.json", "b.json"]]) {
      const result = await pagestone([...args, "--json"]);
      assert.equal(result.code, EXIT_CODES.usage, args.join(" "));
      assert.equal(problem(result.stderr).code, "usage-error");
    }
    // in words of our own, not Node's long message with its open quote
    const option = problem((await pagestone(["render", "--bogus", "--json"])).stderr);
    assert.equal(option.message, "render has no option --bogus.");
  });

  test('a request file named "--json" after "--" does not switch errors to JSON', async () => {
    const result = await pagestone(["validate", "--", "--json"]);
    assert.equal(result.code, EXIT_CODES.file);
    assert.match(result.stderr, /^pagestone: /);
  });

  test("--version prints the package's version, the print browser's build and state, and the sandbox level", async () => {
    const manifest = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
    const result = await pagestone(["--version"]);
    const [version, browser, level] = result.stdout.toString().split("\n");
    assert.equal(version, manifest.version);
    assert.match(
      browser ?? "",
      /^Print browser: Chrome Headless Shell [\d.]+ \(build \d+\), installed$/,
    );
    assert.equal(level, "Sandbox level: full (browser.sandbox)");
    const env = { PLAYWRIGHT_BROWSERS_PATH: "/nonexistent/browsers" };
    const missing = (await pagestone(["--version"], { env })).stdout.toString();
    assert.match(missing, /\(build \d+\), not installed\n/);
    const setuid = { PAGESTONE_BROWSER_SANDBOX: "setuid" };
    const lowered = (await pagestone(["--version"], { env: setuid })).stdout.toString();
    assert.match(lowered, /^Sandbox level: setuid \(browser\.sandbox\)$/m);
    // a wrong setting does not stop --version
    const wrong = await pagestone(["--version"], { env: { PAGESTONE_BROWSER_SANDBOX: "none" } });
    assert.equal(wrong.code, 0);
    assert.match(wrong.stdout.toString(), /^Sandbox level: not read/m);
  });
});

suite("the display name", () => {
  test("PAGESTONE_CLI_NAME replaces the name in help and messages, without control characters", async () => {
    // without the default docs link and support line, which link Pagestone's site
    const links = { PAGESTONE_BRANDING_DOCS_URL: "none", PAGESTONE_BRANDING_SUPPORT: "none" };
    const env = { ...links, PAGESTONE_CLI_NAME: "Acme\u001b[31m Reports" };
    for (const args of [["--help"], ["render", "--help"], ["validate", "--help"]]) {
      const help = (await pagestone(args, { env })).stdout.toString();
      assert.match(help, /Usage: Acme\[31m Reports/);
      assert.ok(!namesPagestone(help), help);
      assert.ok(!help.includes("\u001b"), "no escape character");
    }
    const dollars = await pagestone(["--help"], { env: { PAGESTONE_CLI_NAME: "a$&b" } });
    assert.match(dollars.stdout.toString(), /Usage: a\$&b /);
    const path = "\u009b2J\u202e\u{e0041}.json";
    const json = await pagestone(["validate", path, "--json"]);
    assert.ok(!/[\u009b\u202e]|\u{e0041}/u.test(json.stderr), "no C1 or formatting character");
    assert.match((JSON.parse(json.stderr) as { message: string }).message, /\u{e0041}\.json/u);
    const error = await pagestone(["print"], { env });
    assert.match(error.stderr, /^Acme\[31m Reports: /);
    assert.ok(!namesPagestone(error.stderr), error.stderr);
  });

  test(
    "the name never comes from the program's path: a symlink under another name changes nothing",
    { skip: !posix },
    async () => {
      const link = join(work.dir, "acme-reports");
      symlinkSync(BIN, link);
      const help = (await pagestone(["--help"], { program: link })).stdout.toString();
      assert.match(help, /Usage: pagestone /);
      assert.doesNotMatch(help, /acme/);
    },
  );
});

suite("a request that is no JSON", () => {
  test("text that is no JSON or no UTF-8 exits with 1, without quoting it", async () => {
    for (const stdin of [Buffer.from('{"secret": tru'), Buffer.from([0x7b, 0xff, 0x7d])]) {
      const result = await pagestone(["validate", "--json"], { stdin });
      assert.equal(result.code, EXIT_CODES.input);
      assert.equal(problem(result.stderr).code, "request-syntax");
      assert.doesNotMatch(result.stderr, /secret/);
    }
  });

  test("text that is no JSON is refused at the line and column where the parser gives them", async () => {
    const messages = {
      '{\n  "secret": 1,\n}\n': "Standard input is not JSON: the error is at line 3, column 1.",
      '{"secret": ", ]", "b": [1 ,\n]}':
        "Standard input is not JSON: the error is at line 1, column 27.",
      '{"secret": [\n': "Standard input is not JSON: the error is at line 1, column 13.",
      '{"secret": True}': "Standard input is not JSON.",
    };
    for (const [stdin, message] of Object.entries(messages)) {
      const result = await pagestone(["validate", "--json"], { stdin });
      assert.equal(problem(result.stderr).message, message);
      assert.doesNotMatch(result.stderr, /secret/);
    }
  });

  test("empty standard input is named as no request, with how to give one", async () => {
    const result = await pagestone(["render", "--json"], { stdin: "" });
    assert.equal(result.code, EXIT_CODES.input);
    const { code, message, hint } = problem(result.stderr);
    assert.equal(code, "request-syntax");
    assert.equal(message, "Standard input is empty: no request came.");
    assert.match(hint ?? "", /request\.json, or pipe the request in/);
    writeFileSync(join(work.dir, "empty.json"), "\n");
    const file = problem(
      (await pagestone(["validate", "empty.json", "--json"], { cwd: work.dir })).stderr,
    );
    assert.equal(file.message, "empty.json is empty: no request came.");
    assert.equal(file.hint, "Send a render request as JSON.");
  });
});

suite("validate", () => {
  test("a valid request with its data exits with 0, from a file or from standard input", async () => {
    const data = ["--data", "services=services.csv"];
    const fromFile = await pagestone(["validate", "request.json", ...data], { cwd: work.dir });
    assert.equal(fromFile.code, EXIT_CODES.ok, fromFile.stderr);
    const stdin = JSON.stringify(REQUEST);
    const fromStdin = await pagestone(["validate", "-", ...data], { stdin, cwd: work.dir });
    assert.equal(fromStdin.code, EXIT_CODES.ok, fromStdin.stderr);
  });

  test("with --json, a valid request without warnings is the line REST answers", async () => {
    const args = ["validate", "request.json", "--data", "services=services.csv", "--json"];
    const result = await pagestone(args, { cwd: work.dir });
    assert.equal(result.code, EXIT_CODES.ok, result.stderr);
    assert.equal(result.stdout.toString(), '{"valid":true}\n');
  });

  test("an invalid request exits with 1 and lists every error with its path", async () => {
    const request = { schemaVersion: 1, report: { schemaVersion: 1, sections: [{}] }, extra: 1 };
    const result = await pagestone(["validate", "--json"], { stdin: JSON.stringify(request) });
    assert.equal(result.code, EXIT_CODES.input);
    const found = problem(result.stderr);
    assert.equal(found.code, "request-invalid");
    assert.deepEqual(found.errors?.map((e) => e.path).sort(), [
      "/extra",
      "/report/sections/0/blocks",
    ]);
  });

  test("a request that is a folder, a device or missing exits with 3", async () => {
    const paths = [work.dir, join(work.dir, "missing.json"), ...(posix ? ["/dev/zero"] : [])];
    for (const path of paths) {
      const result = await pagestone(["validate", path, "--json"]);
      assert.equal(result.code, EXIT_CODES.file, path);
      assert.match(problem(result.stderr).code, /^file-/);
    }
  });
});

suite("validate reads the data", () => {
  test("the data is checked as render reads it: a missing data set or column fails", async () => {
    const without = await pagestone(["validate", "request.json", "--json"], { cwd: work.dir });
    assert.equal(without.code, EXIT_CODES.input, without.stderr);
    assert.equal(problem(without.stderr).code, "data-content");
    // the hint names the option that gives a data set its file
    assert.match(problem(without.stderr).hint ?? "", /--data <name>=<file>/);
    // a chart of a column the data set does not have passes the schemas, and fails its render
    const chart = {
      type: "chart",
      chart: "pie",
      data: "services",
      category: "service",
      value: "nope",
    };
    const request = structuredClone(REQUEST);
    request.report.sections[0]?.blocks.push(chart);
    const args = ["validate", "-", "--data", "services=services.csv", "--json"];
    const result = await pagestone(args, { stdin: JSON.stringify(request), cwd: work.dir });
    assert.equal(result.code, EXIT_CODES.input, result.stderr);
    const found = problem(result.stderr);
    assert.deepEqual(
      [found.code, found.path],
      ["block-column-missing", "/report/sections/0/blocks/2/value"],
    );
  });
});
