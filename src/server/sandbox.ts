// The print browser's sandbox level on a server (decision 0008). A server whose browser may print
// without the seccomp-bpf filter (browser.sandbox setuid) does not start without sign-in when other
// machines may reach it (open.ts: beyond loopback, or through server.publicUrl or
// server.allowedHosts), unless the operator also sets server.allowUnauthenticatedSetuid: anyone who reaches
// such a server could hand that browser what to print. With that setting it starts, and warns at
// its start and again every hour, so the choice stays in the log. Webhooks on such a server stay
// refused (webhooks/start.ts). Once the browser started, a server at the level setuid warns of a
// missing filter (readiness.ts).
import { docsLink, sitePage, type Branding, type Settings } from "../engine/index.ts";
import type { Log } from "./log.ts";

/** How often a server open to anyone with a lowered sandbox repeats its warning: every hour. */
const OPEN_SETUID_REMINDER_MS = 3_600_000;

/** Where the level setuid and what it costs are explained. */
const HOST_DOCS = "getting-started/host.md#a-host-without-user-namespaces";

/**
 * Whether the browser may print without its filter on a server without sign-in that other
 * machines may reach: `reach` says why they may (open.ts), undefined when they may not.
 */
const openSetuid = (settings: Settings, reach: string | undefined): reach is string =>
  reach !== undefined && settings.browser.sandbox === "setuid";

/**
 * Why the server does not start with its browser's sandbox lowered on a server without sign-in that
 * other machines may reach (`reach`), with the link to the host page as `docs`, or undefined: also
 * undefined with server.allowUnauthenticatedSetuid. It names the three ways out; the loopback one
 * holds only where no proxy or other machine reaches the server, which in a container is the
 * container itself. Its text has a fixed length, so log.ts's limit of 500 characters never cuts it,
 * and the link has a field of its own.
 */
export function openSandboxProblem(
  settings: Settings,
  branding: Branding,
  { reach }: { reach: string | undefined },
): { message: string; docs: string | undefined } | undefined {
  if (!openSetuid(settings, reach) || settings.server.allowUnauthenticatedSetuid) return undefined;
  const message =
    `browser.sandbox is setuid without sign-in, and ${reach}: its browser may lack the ` +
    "seccomp-bpf filter. Set auth.tokens or auth.issuers; listen on 127.0.0.1 without " +
    "server.publicUrl and server.allowedHosts, only where no proxy or other machine reaches it " +
    "(a proxy on this machine is not detected); or set server.allowUnauthenticatedSetuid to true.";
  return { message, docs: docsLink(branding, sitePage(HOST_DOCS)) };
}

/**
 * The warning of a server that is open to anyone with its sandbox lowered, as
 * server.allowUnauthenticatedSetuid allows, or undefined for any other server.
 */
export function openSandboxWarning(
  settings: Settings,
  reach: string | undefined,
): string | undefined {
  if (!openSetuid(settings, reach)) return undefined;
  return (
    `The server runs without sign-in with browser.sandbox setuid, and ${reach}, as ` +
    "server.allowUnauthenticatedSetuid allows: whoever reaches it can have a browser print that " +
    "may run without the seccomp-bpf filter of system calls."
  );
}

/**
 * Writes `warning` now and every `everyMs` while the server runs, as the event `open_setuid` at
 * every level but off. Returns what stops the repeats.
 * @internal exported for its test, which repeats it in milliseconds rather than hours.
 */
export function warnOpenSetuid(
  log: Log,
  warning: string,
  host: string,
  everyMs = OPEN_SETUID_REMINDER_MS,
): () => void {
  const write = () => {
    log.write("warn", "open_setuid", warning, { host }, true);
  };
  write();
  // the repeats keep no process alive that would otherwise end
  const timer = setInterval(write, everyMs).unref();
  return () => {
    clearInterval(timer);
  };
}

/**
 * The stop of a server that writes `warning`, if any, now and every hour until `stop` is called
 * (warnOpenSetuid).
 */
export function warnWhileRunning(
  warning: string | undefined,
  log: Log,
  host: string,
  stop: () => Promise<void>,
): () => Promise<void> {
  if (warning === undefined) return stop;
  const quiet = warnOpenSetuid(log, warning, host);
  return () => {
    quiet();
    return stop();
  };
}

/**
 * Writes, at every level but off, that a server at the level setuid without sign-in on loopback
 * cannot see a proxy on its own machine: one that sends a loopback Host needs neither
 * server.publicUrl nor server.allowedHosts, so open.ts counts such a server as not reached from
 * other machines (`reach` undefined).
 */
export function warnUnseenProxy(
  log: Log,
  settings: Settings,
  { signedIn, reach }: { signedIn: boolean; reach: string | undefined },
): void {
  if (signedIn || reach !== undefined || settings.browser.sandbox !== "setuid") return;
  log.write(
    "warn",
    "setuid_without_sign_in",
    "The server runs without sign-in on loopback with browser.sandbox setuid. A proxy on this " +
      "machine is not detected: if one forwards callers to the server, whoever reaches the proxy " +
      "can have a browser print that may run without the seccomp-bpf filter of system calls. Then " +
      "set auth.tokens or auth.issuers.",
    { host: settings.server.host },
    true,
  );
}
