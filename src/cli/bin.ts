#!/usr/bin/env node
// The program behind the command `pagestone` (package.json "bin"). It always runs: npm links it
// under its own name, and an operator may add a symlink, so it does not compare its own path with
// argv[1]. The exit code is set, not forced, so the output is written in full before Node.js ends.
import { runCli } from "./index.ts";

// a reader that goes away, such as `pagestone --help | head -1`, is no crash: render reports it
// itself, and for help and messages there is nobody left to tell
process.stdout.on("error", () => undefined);

process.exitCode = await runCli(process.argv.slice(2), {
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
  env: process.env,
});
