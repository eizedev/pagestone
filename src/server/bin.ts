#!/usr/bin/env node
// The command `pagestone-server`: it runs the REST server
// (docs/reference/rest-api.md#starting-the-server). It
// takes no arguments: the configuration file PAGESTONE_CONFIG names and the PAGESTONE_ variables
// set everything. SIGTERM and SIGINT stop it after the renders that run have finished. What it
// says goes to standard error through the server's log (docs/reference/operations.md).
import { START_EXIT_CODE, startServer } from "./start.ts";

const server = await startServer({ env: process.env, stderr: process.stderr });
if (typeof server === "number") {
  process.exitCode = server;
} else {
  const stop = () => {
    // the log says why
    server.close().catch(() => {
      process.exitCode = START_EXIT_CODE;
    });
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  // the log says why
  await server.ready.catch(() => {
    process.exitCode = START_EXIT_CODE;
  });
}
