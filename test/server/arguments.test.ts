// The arguments of `pagestone-server` (#450): --help and --version answer without starting the
// server, and any other argument stops it with exit code 2 and a hint, so that a mistyped option
// does not start a server that ignores it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { packageVersion } from "../../src/engine/index.ts";

const BIN = fileURLToPath(new URL("../../src/server/bin.ts", import.meta.url));

/** Runs the command with `args`; a server that started instead is ended after 20 s. */
function run(...args: string[]) {
  const result = spawnSync(process.execPath, [BIN, ...args], {
    encoding: "utf8",
    timeout: 20_000,
    // a server that starts anyway listens on a port of its own choosing, never on 8080
    env: { ...process.env, PAGESTONE_SERVER_PORT: "0" },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

test("--help and -h print the usage to standard output, and the server does not start", () => {
  for (const flag of ["--help", "-h"]) {
    const { status, stdout, stderr } = run(flag);
    assert.equal(status, 0, stderr);
    assert.match(stdout, /^Usage: pagestone-server\n/);
    assert.match(stdout, /--version/);
    assert.match(stdout, /Docs: https:\/\/pagestone\.dev\/reference\/rest-api\//);
    assert.equal(stderr, "");
  }
});

test("--version prints the package's version, and the server does not start", () => {
  const { status, stdout, stderr } = run("--version");
  assert.equal(status, 0, stderr);
  assert.equal(stdout, `${packageVersion()}\n`);
});

test("any other argument exits 2 with a hint that names it", () => {
  for (const [args, named] of [
    [["--port", "9000"], "--port"],
    [["serve"], "serve"],
    [["--help", "--extra"], "--extra"],
    [[""], ""],
  ] as const) {
    const { status, stdout, stderr } = run(...args);
    assert.equal(status, 2, `${args.join(" ")}: ${stderr}`);
    assert.equal(stdout, "");
    assert.ok(stderr.includes(`but got ${JSON.stringify(named)}`), stderr);
    assert.match(stderr, /Run "pagestone-server --help"/);
  }
});

test("two options together exit 2 and say to give one alone", () => {
  const { status, stdout, stderr } = run("-h", "--version");
  assert.equal(status, 2, stderr);
  assert.equal(stdout, "");
  assert.match(stderr, /takes --help or --version alone/);
});
