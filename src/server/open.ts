// A server open to anyone: one without sign-in that listens beyond loopback. It starts only when the
// operator allows it with server.allowUnauthenticated, and then warns (rest-api.md#running-without-
// sign-in). What may not run on such a server even then is checked here too: webhooks that may
// reach any host (webhooks/start.ts) and a lowered sandbox (sandbox.ts).
import { isIP } from "node:net";
import type { Branding, Settings } from "../engine/index.ts";
import { openSandboxProblem } from "./sandbox.ts";
import { openWebhooksProblem } from "./webhooks/start.ts";

/**
 * Whether `host` is reached only from this machine.
 * @internal exported for its test, which checks addresses a test machine cannot listen on.
 */
export function isLoopback(host: string): boolean {
  if (host.toLowerCase() === "localhost") return true;
  if (isIP(host) === 4) return host.startsWith("127.");
  return isIP(host) === 6 && /^(::1|::ffff:127\.[\d.]+)$/i.test(host);
}

/**
 * Whether the server is open to anyone, and why it does not start if it may not be: open without
 * server.allowUnauthenticated, or open with webhooks or a sandbox that may not run open.
 */
export function openServer(
  settings: Settings,
  branding: Branding,
  signedIn: boolean,
): { open: boolean; problem?: string } {
  const { host, allowUnauthenticated } = settings.server;
  const open = !signedIn && !isLoopback(host);
  if (open && !allowUnauthenticated) {
    const problem =
      `it has no sign-in, and ${host} may be reached from other machines. ` +
      "Set auth.tokens or auth.issuers, listen on 127.0.0.1, or set server.allowUnauthenticated to true behind a proxy that signs callers in.";
    return { open, problem };
  }
  const problem =
    openWebhooksProblem(settings, branding, { open, host }) ??
    openSandboxProblem(settings, branding, { open, host });
  return problem === undefined ? { open } : { open, problem };
}
