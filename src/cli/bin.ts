#!/usr/bin/env node
// The program behind the command `pagestone` (package.json "bin"). It always runs: npm links it
// under its own name, and an operator may add a symlink, so it does not compare its own path with
// argv[1]. The exit code is set, not forced, so the output is written in full before Node.js ends.
import { runCli } from "./index.ts";

process.exitCode = await runCli(process.argv.slice(2), {
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
  env: process.env,
});
