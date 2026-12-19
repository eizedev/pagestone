// A server open to anyone: one without sign-in that listens beyond loopback. It starts only when the
// operator allows it with server.allowUnauthenticated, and then warns (rest-api.md#running-without-
// sign-in). What may not run on such a server even then is checked here too: webhooks that may
// reach any host (webhooks/start.ts) and a lowered sandbox (sandbox.ts), which also counts a server
// on loopback as reached from other machines when its settings name an address beyond it.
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
 * What makes a server without sign-in reached from other machines though it listens on loopback:
 * server.publicUrl or server.allowedHosts naming a host beyond loopback, as a proxy in front of
 * it, or another container that reaches it, needs. Undefined when they name none.
 */
function reachedThrough(settings: Settings): string | undefined {
  const { publicUrl, allowedHosts } = settings.server;
  // URL writes an IPv6 address in brackets
  if (publicUrl !== "" && !isLoopback(new URL(publicUrl).hostname.replace(/^\[(.*)\]$/, "$1"))) {
    return "server.publicUrl names an address beyond loopback";
  }
  const beyond = allowedHosts.find((name) => !isLoopback(name));
  return beyond === undefined ? undefined : "server.allowedHosts names a host beyond loopback";
}

/**
 * Whether the server is open to anyone, and why it does not start if it may not be: open without
 * server.allowUnauthenticated, or open with webhooks or a sandbox that may not run open.
 */
export function openServer(
  settings: Settings,
  branding: Branding,
  signedIn: boolean,
): { open: boolean; reach?: string; problem?: string; docs?: string } {
  const { host, allowUnauthenticated } = settings.server;
  const open = !signedIn && !isLoopback(host);
  if (open && !allowUnauthenticated) {
    const problem =
      `it has no sign-in, and ${host} may be reached from other machines. ` +
      "Set auth.tokens or auth.issuers, listen on 127.0.0.1, or set server.allowUnauthenticated to true behind a proxy that signs callers in.";
    return { open, problem };
  }
  // a lowered sandbox counts a proxy or a container in front of a loopback server too (decision 0008)
  const through = signedIn || open ? undefined : reachedThrough(settings);
  const reach = open ? "it listens beyond loopback (server.host)" : through;
  const result = reach === undefined ? { open } : { open, reach };
  const webhooks = openWebhooksProblem(settings, branding, { open, host });
  if (webhooks !== undefined) return { ...result, problem: webhooks };
  const sandbox = openSandboxProblem(settings, branding, { reach });
  if (sandbox === undefined) return result;
  const { message, docs } = sandbox;
  return docs === undefined
    ? { ...result, problem: message }
    : { ...result, problem: message, docs };
}
