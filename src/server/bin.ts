#!/usr/bin/env node
// The command `pagestone-server`: it runs the REST server
// (docs/reference/rest-api.md#starting-the-server). It
// takes no arguments: the configuration file PAGESTONE_CONFIG names and the PAGESTONE_ variables
// set everything. SIGTERM and SIGINT stop it after the renders that run have finished.
import { START_EXIT_CODE, startServer } from "./start.ts";

const server = await startServer({ env: process.env, stderr: process.stderr });
if (typeof server === "number") {
  process.exitCode = server;
} else {
  const stop = () => {
    server.close().catch((error: unknown) => {
      process.stderr.write(`The server did not stop cleanly: ${(error as Error).message}\n`);
      process.exitCode = START_EXIT_CODE;
    });
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  process.stderr.write(`Listening on ${server.url}\n`);
  try {
    await server.ready;
  } catch (error) {
    process.stderr.write(`The server stops: ${(error as Error).message}\n`);
    process.exitCode = START_EXIT_CODE;
  }
}
