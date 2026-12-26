// install-browser: it lists its plan without a download, installs only when asked, checks the
// browser through the engine's launch path, and fails without a stack trace. The download host is
// a closed local port in every test, so no test reaches the network: an installed browser needs
// no download, and a missing one fails at once.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { EXIT_CODES } from "../../src/cli/problems.ts";
import { CLOSED, pagestone, problem, scratch } from "./run.ts";

let work: ReturnType<typeof scratch>;
before(() => {
  work = scratch();
});
after(() => {
  work.remove();
});

test("--dry-run lists what it would download and where to, and downloads nothing", async () => {
  const browsers = join(work.dir, "dry");
  const env = { ...CLOSED, PLAYWRIGHT_BROWSERS_PATH: browsers };
  const result = await pagestone(["install-browser", "--dry-run"], { env });
  assert.equal(result.code, EXIT_CODES.ok, result.stderr);
  const plan = result.stdout.toString();
  assert.match(plan, /^ {2}Install location: .*chromium_headless_shell-/m, "one line per field");
  assert.ok(plan.includes("http://127.0.0.1:9/"), plan);
  assert.equal(existsSync(browsers), false);
});

test("control characters from the environment reach the terminal as ?", async () => {
  const env = { ...CLOSED, PLAYWRIGHT_BROWSERS_PATH: join(work.dir, "\u001b[2J") };
  const result = await pagestone(["install-browser", "--dry-run"], { env });
  assert.equal(result.code, EXIT_CODES.ok, result.stderr);
  assert.ok(!result.stdout.toString().includes("\u001b"), "no escape character");
  assert.match(result.stdout.toString(), /\?\[2J/);
});

test("the plan leaves out a mirror's user and password", async () => {
  for (const password of ["secret", "a@secret", "secret@b@c", "secret/b", "a/b@secret"]) {
    const mirror = `http://user:${password}@127.0.0.1:9`;
    const env = {
      ...CLOSED,
      PLAYWRIGHT_DOWNLOAD_HOST: mirror,
      PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST: mirror,
    };
    const result = await pagestone(["install-browser", "--dry-run"], { env });
    assert.equal(result.code, EXIT_CODES.ok, result.stderr);
    const plan = result.stdout.toString();
    assert.ok(!/secret|@/.test(plan), plan);
    assert.match(plan, /http:\/\/127\.0\.0\.1:9\//);
  }
});

test("a mirror that is no web address is refused before the start, without its password", async () => {
  for (const name of ["PLAYWRIGHT_DOWNLOAD_HOST", "npm_config_playwright_chromium_download_host"]) {
    for (const mirror of ["user:secret@127.0.0.1:9", "ftp://user:secret@127.0.0.1:9"]) {
      const env = { ...CLOSED, [name]: mirror };
      for (const flags of [["--dry-run"], []]) {
        const result = await pagestone(["install-browser", ...flags], { env });
        assert.equal(result.code, EXIT_CODES.engine);
        assert.match(result.stderr, new RegExp(`\\(browser-install\\)[^]*${name}.*https?://`));
        assert.doesNotMatch(`${result.stdout.toString()}${result.stderr}`, /secret|user:/);
      }
    }
  }
  const spaced = {
    ...CLOSED,
    PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST: " http://user:sec/ret@127.0.0.1:9",
  };
  const result = await pagestone(["install-browser", "--dry-run"], { env: spaced });
  assert.equal(result.code, EXIT_CODES.ok, result.stderr);
  assert.doesNotMatch(result.stdout.toString(), /sec|ret@/);
});

test("an installed browser needs no download, and starts with its sandbox", async () => {
  const result = await pagestone(["install-browser"], { env: CLOSED });
  assert.equal(result.code, EXIT_CODES.ok, result.stderr);
  assert.match(result.stdout.toString(), /installed in .*chromium_headless_shell-.* and it starts/);
  assert.match(result.stdout.toString(), /install-browser --check/);
  assert.match(result.stdout.toString(), /^Sandbox: (?!unknown)[a-z+]+ \(.+\)$/m);
});

test("a failed download exits with 4 and browser-install, without a stack trace", async () => {
  const env = { ...CLOSED, PLAYWRIGHT_BROWSERS_PATH: join(work.dir, "failed") };
  const result = await pagestone(["install-browser"], { env });
  assert.equal(result.code, EXIT_CODES.engine, result.stderr);
  assert.match(result.stderr, /\(browser-install\)/);
  const output = `${result.stdout.toString()}${result.stderr}`;
  assert.doesNotMatch(output, /\n\s+at /);
  const json = await pagestone(["install-browser", "--json"], { env });
  assert.equal(problem(json.stderr).code, "browser-install");
});

test("--check downloads nothing, shows the build, the folder and its state, and names the missing browser", async () => {
  const browsers = join(work.dir, "check");
  const env = { ...CLOSED, PLAYWRIGHT_BROWSERS_PATH: browsers };
  const result = await pagestone(["install-browser", "--check", "--json"], { env });
  assert.equal(result.code, EXIT_CODES.engine);
  assert.equal(problem(result.stderr).code, "browser-missing");
  const lines = result.stdout.toString().split("\n");
  assert.match(lines[0] ?? "", /^Print browser: Chrome Headless Shell [\d.]+ \(build \d+\)$/);
  assert.equal(lines[1], `Folder: ${browsers} (set by PLAYWRIGHT_BROWSERS_PATH)`);
  assert.equal(lines[2], "State: not installed");
  assert.equal(existsSync(browsers) && readdirSync(browsers).length > 0, false);
});

test("--check of the installed browser shows its state, then starts it", async () => {
  const result = await pagestone(["install-browser", "--check"], { env: CLOSED });
  assert.equal(result.code, EXIT_CODES.ok, result.stderr);
  assert.match(
    result.stdout.toString(),
    /^State: installed\nThe print browser starts, with its sandbox\.\nSandbox: (?!unknown)[a-z+]+ \(.+\)\nSandbox level: full \(browser\.sandbox\)$/m,
  );
});

test("--check starts the browser at the sandbox level of the operator's settings", async () => {
  const result = await pagestone(["install-browser", "--check"], {
    env: { ...CLOSED, PAGESTONE_BROWSER_SANDBOX: "setuid" },
  });
  assert.equal(result.code, EXIT_CODES.ok, result.stderr);
  assert.match(result.stdout.toString(), /^Sandbox level: setuid \(browser\.sandbox\)$/m);
  const wrong = await pagestone(["install-browser", "--check", "--config", "/nonexistent.json"]);
  assert.equal(wrong.code, EXIT_CODES.usage, "the settings are read, from --config too");
});

test("a wrong setting blocks no plan: --dry-run does not read the settings", async () => {
  const env = { ...CLOSED, PLAYWRIGHT_BROWSERS_PATH: join(work.dir, "dry-wrong") };
  const result = await pagestone(
    ["install-browser", "--dry-run", "--config", "/nonexistent.json"],
    {
      env,
    },
  );
  assert.equal(result.code, EXIT_CODES.ok, result.stderr);
});

test("--check with --dry-run, and a file, are wrong usage", async () => {
  for (const args of [["--check", "--dry-run"], ["request.json"]]) {
    const result = await pagestone(["install-browser", ...args, "--json"]);
    assert.equal(result.code, EXIT_CODES.usage, args.join(" "));
  }
});
