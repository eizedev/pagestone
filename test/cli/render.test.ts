// render as people run it: the request from a file or standard input, the PDF to a file or
// standard output, data files only from under the root, and the engine's errors with their codes.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { objectNamesRequest } from "../engine/charts/fixtures.ts";
import { BIN, CLOSED, pagestone, problem, REQUEST, scratch, SERVICES_CSV } from "./run.ts";

const PDF = Buffer.from("%PDF-");

let work: ReturnType<typeof scratch>;
before(() => {
  work = scratch();
  writeFileSync(join(work.dir, "request.json"), JSON.stringify(REQUEST));
  writeFileSync(join(work.dir, "services.csv"), SERVICES_CSV);
});
after(() => {
  work.remove();
});

test("writes the PDF to a file, with the data set from a file under the root", async () => {
  const output = join(work.dir, "report.pdf");
  const args = ["render", "request.json", "--data", "services=services.csv", "-o", output];
  const result = await pagestone(args, { cwd: work.dir });
  assert.equal(result.code, EXIT_CODES.ok, result.stderr);
  assert.equal(result.stdout.length, 0);
  assert.deepEqual(readFileSync(output).subarray(0, PDF.length), PDF);
});

test("reads the request from standard input and writes the PDF to standard output", async () => {
  const args = ["render", "--data", "services=services.csv"];
  const result = await pagestone(args, { cwd: work.dir, stdin: JSON.stringify(REQUEST) });
  assert.equal(result.code, EXIT_CODES.ok, result.stderr);
  assert.deepEqual(result.stdout.subarray(0, PDF.length), PDF);
});

test("refuses a data file outside the root and writes no PDF", async () => {
  const output = join(work.dir, "refused.pdf");
  const outsideFiles = ["../services.csv", join(work.dir, "..", "x.csv"), "/etc/hosts"];
  for (const file of outsideFiles) {
    const args = ["render", "request.json", "--data", `services=${file}`, "-o", output, "--json"];
    const result = await pagestone(args, { cwd: work.dir });
    assert.equal(result.code, EXIT_CODES.file, file);
    assert.equal(problem(result.stderr).code, "file-outside-root");
    assert.equal(existsSync(output), false);
  }
});

test("--root takes the place of the request file's folder", async () => {
  const args = ["render", join(work.dir, "request.json"), "--data", "services=/etc/hosts"];
  const refused = await pagestone([...args, "--root", work.dir, "--json"]);
  assert.equal(problem(refused.stderr).code, "file-outside-root");
  const sub = await pagestone(["render", "--root", "/nonexistent-root", "--json"], {
    stdin: JSON.stringify(REQUEST),
  });
  assert.equal(sub.code, EXIT_CODES.file);
});

test("an engine error exits with 1 and keeps its code and its path into the request", async () => {
  const missing = await pagestone(["render", "request.json", "--json"], { cwd: work.dir });
  assert.equal(missing.code, EXIT_CODES.input);
  assert.deepEqual(problem(missing.stderr), {
    ...problem(missing.stderr),
    code: "data-content",
    path: "/data/0",
  });
  const unknown = await pagestone(["render", "-", "--json"], {
    stdin: JSON.stringify({
      ...REQUEST,
      data: undefined,
      template: "nope",
      report: { schemaVersion: 1, sections: [{ blocks: [{ type: "heading", text: "Uptime" }] }] },
    }),
  });
  assert.equal(unknown.code, EXIT_CODES.input);
  assert.equal(problem(unknown.stderr).code, "template-unknown");
});

test("a text block over a limit names its place in the request, as text and as JSON", async () => {
  const deep = { type: "text", format: "html", content: "<div>".repeat(101) + "x" };
  const stdin = JSON.stringify({
    schemaVersion: 1,
    report: { schemaVersion: 1, sections: [{ blocks: [{ type: "heading", text: "x" }, deep] }] },
  });
  const json = await pagestone(["render", "-", "--json"], { stdin });
  assert.equal(json.code, EXIT_CODES.input, json.stderr);
  const found = problem(json.stderr);
  assert.deepEqual(
    [found.code, found.path],
    ["text-nesting-too-deep", "/report/sections/0/blocks/1/content"],
  );
  const text = await pagestone(["render", "-"], { stdin });
  assert.match(text.stderr, /^ {2}at \/report\/sections\/0\/blocks\/1\/content$/m);
});

test("a --data that names no file, or a data set twice, is wrong usage", async () => {
  for (const data of [
    ["services"],
    ["=services.csv"],
    ["services="],
    ["services=a", "services=b"],
  ]) {
    const args = ["render", "request.json", "--json", ...data.flatMap((d) => ["--data", d])];
    const result = await pagestone(args, { cwd: work.dir });
    assert.equal(result.code, EXIT_CODES.usage, data.join(" "));
  }
});

test("without a terminal, a browser that is not installed exits with 4 and browser-missing, names the ways, and downloads nothing", async () => {
  const browsers = join(work.dir, "no-browsers");
  const env = { PLAYWRIGHT_BROWSERS_PATH: browsers };
  const args = ["render", "request.json", "--data", "services=services.csv", "--json"];
  const result = await pagestone(args, { cwd: work.dir, env });
  assert.equal(result.code, EXIT_CODES.engine, result.stderr);
  const { code, message, hint } = problem(result.stderr);
  assert.equal(code, "browser-missing");
  assert.doesNotMatch(message ?? "", /older build/);
  assert.match(hint ?? "", /pagestone install-browser/);
  assert.match(hint ?? "", /--auto-install/);
  assert.match(hint ?? "", /PAGESTONE_BROWSER_AUTO_INSTALL=true/);
  assert.match(hint ?? "", /container image/);
  assert.equal(existsSync(browsers), false, "no browser was downloaded");
});

test("--auto-install and PAGESTONE_BROWSER_AUTO_INSTALL install without asking, and say so", async () => {
  const runs = [
    { flags: ["--auto-install"], env: {} },
    { flags: [], env: { PAGESTONE_BROWSER_AUTO_INSTALL: "true" } },
  ];
  for (const { flags, env } of runs) {
    const browsers = join(work.dir, `auto-${String(flags.length)}`);
    const args = ["render", "request.json", "--data", "services=services.csv", ...flags];
    const all = { ...CLOSED, ...env, PLAYWRIGHT_BROWSERS_PATH: browsers };
    const result = await pagestone(args, { cwd: work.dir, env: all });
    // the download host is a closed port, so the install itself fails
    assert.equal(result.code, EXIT_CODES.engine, result.stderr);
    assert.match(result.stderr, /installing the print browser .* without asking/);
    assert.match(result.stderr, /\(browser-install\)/);
  }
});

test("mcp with browser.autoInstall installs before it serves", async () => {
  const env = { ...CLOSED, PAGESTONE_BROWSER_AUTO_INSTALL: "true" };
  const all = { ...env, PLAYWRIGHT_BROWSERS_PATH: join(work.dir, "auto-mcp") };
  const result = await pagestone(["mcp", "--output", work.dir], { cwd: work.dir, env: all });
  assert.equal(result.code, EXIT_CODES.engine, result.stderr);
  assert.match(result.stderr, /installing the print browser .* without asking/);
  assert.match(result.stderr, /\(browser-install\)/);
});

test("a folder with only an older build is outdated, and the message says so", async () => {
  const browsers = join(work.dir, "old-browsers");
  mkdirSync(join(browsers, "chromium_headless_shell-1000"), { recursive: true });
  writeFileSync(join(browsers, "chromium_headless_shell-1000", "INSTALLATION_COMPLETE"), "");
  const env = { PLAYWRIGHT_BROWSERS_PATH: browsers };
  const args = ["render", "request.json", "--data", "services=services.csv"];
  const result = await pagestone(args, { cwd: work.dir, env });
  assert.equal(result.code, EXIT_CODES.engine, result.stderr);
  assert.match(result.stderr, /is not installed\. Only an older build \(1000\) is there/);
  assert.match(result.stderr, /^- run "pagestone install-browser" once$/m);
  assert.deepEqual(readdirSync(browsers), ["chromium_headless_shell-1000"], "nothing changed");
});

test("a reader that closes standard output early gets exit 3 and no stack trace", async () => {
  const child = spawn(process.execPath, [BIN, "render", "--data", "services=services.csv"], {
    cwd: work.dir,
    stdio: ["pipe", "pipe", "pipe"],
  });
  // the reader goes away before the PDF is written, as `head -c 0` would
  child.stdout.destroy();
  child.stdin.end(JSON.stringify(REQUEST));
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
  const code = await new Promise((done) => child.on("close", done));
  assert.equal(code, EXIT_CODES.file, stderr);
  assert.match(stderr, /\(file-unwritable\)/);
  assert.doesNotMatch(stderr, /\n\s+at /);
});

test("a pivot's view lists each issue at its place in the request, as text and as JSON", async () => {
  const pivot = { type: "pivot", data: "services", view: { rows: ["region"], cols: ["owner"] } };
  const stdin = JSON.stringify({
    schemaVersion: 1,
    data: [{ name: "services", format: "csv", content: SERVICES_CSV }],
    report: { schemaVersion: 1, sections: [{ blocks: [pivot] }] },
  });
  const at = "/report/sections/0/blocks/0/view";
  const json = await pagestone(["render", "-", "--json"], { stdin });
  assert.equal(json.code, EXIT_CODES.input, json.stderr);
  const found = problem(json.stderr) as { issues?: unknown };
  assert.deepEqual(found.issues, [
    { code: "unknownField", path: `${at}/rows/0` },
    { code: "unknownField", path: `${at}/cols/0` },
  ]);
  const text = await pagestone(["render", "-"], { stdin });
  assert.match(text.stderr, /^ {2}\/report\/sections\/0\/blocks\/0\/view\/rows\/0: unknownField$/m);
  assert.match(text.stderr, /^ {2}\/report\/sections\/0\/blocks\/0\/view\/cols\/0: unknownField$/m);
});

test(
  "names Object.prototype has print as columns, categories and labels of charts",
  { timeout: 60_000 },
  async () => {
    const stdin = JSON.stringify(objectNamesRequest());
    const result = await pagestone(["render", "-"], { stdin });
    assert.equal(result.code, EXIT_CODES.ok, result.stderr);
    assert.deepEqual(result.stdout.subarray(0, PDF.length), PDF);
  },
);
