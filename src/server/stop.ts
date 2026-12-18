// The stop of a listening server (start.ts): it stops reading the issuers' keys, takes no new
// connection, lets the requests that
// run finish within the time limit, ends the webhooks' deliveries and the jobs, then closes the
// browser.
import type { Server } from "node:http";
import type { Routes } from "./routes.ts";

/** How long past the time limit a stop waits for a connection before it ends it. */
const STOP_GRACE_MS = 5000;

/**
 * The stop of a listening server: once, however often it is called. It takes no new connection
 * and waits for the requests that run or wait, each at most the time limit; a connection still
 * open after the limit and STOP_GRACE_MS, such as a caller that never ends its body, is ended.
 * The `stopped` line says how long it took, or an `error` line why the browser did not close.
 */
export function stopper(
  server: Server,
  {
    engine,
    jobs,
    webhooks,
    log,
    signIn,
  }: Pick<Routes, "engine" | "jobs" | "webhooks" | "log" | "signIn">,
  limit: number,
): () => Promise<void> {
  let closing: Promise<void> | undefined;
  const stop = async () => {
    signIn?.issuers?.close();
    const closed = new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
    server.closeIdleConnections();
    const deadline = setTimeout(() => {
      server.closeAllConnections();
    }, limit + STOP_GRACE_MS);
    await closed;
    clearTimeout(deadline);
    try {
      // the webhooks first: a job the stop cancels sends none
      await webhooks?.close();
      await jobs.close();
    } finally {
      await engine.close();
    }
  };
  return () =>
    (closing ??= (async () => {
      const start = performance.now();
      try {
        await stop();
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        log.write("error", "error", `The server did not stop cleanly: ${reason}`, {}, true);
        throw error;
      }
      log.write("info", "info", "stopped", { ms: Math.round(performance.now() - start) }, true);
    })());
}
