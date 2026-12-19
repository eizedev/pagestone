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
const openSetuid = (settings: Settings, reach: string | undefined) =>
  reach !== undefined && settings.browser.sandbox === "setuid";

/**
 * Why the server does not start with its browser's sandbox lowered on a server without sign-in that
 * other machines may reach (`reach`), or undefined: also undefined with
 * server.allowUnauthenticatedSetuid. It names the three ways out; the loopback one holds only where
 * every caller runs where the server does, which in a container is the container itself.
 */
export function openSandboxProblem(
  settings: Settings,
  branding: Branding,
  { reach }: { reach: string | undefined },
): string | undefined {
  if (!openSetuid(settings, reach) || settings.server.allowUnauthenticatedSetuid) return undefined;
  const see = (page: string) => {
    const link = docsLink(branding, sitePage(page));
    return link === undefined ? "" : ` (${link})`;
  };
  // short enough for a log line (log.ts cuts a text at 500 characters), so one link: the host page
  // links the rest
  return (
    `browser.sandbox is setuid without sign-in, and ${reach}: its browser may lack the ` +
    "seccomp-bpf filter. Set auth.tokens or auth.issuers; listen on 127.0.0.1 without " +
    "server.publicUrl and server.allowedHosts, where every caller runs in the same machine or " +
    `container; or set server.allowUnauthenticatedSetuid to true${see(HOST_DOCS)}.`
  );
}

/**
 * The warning of a server that is open to anyone with its sandbox lowered, as
 * server.allowUnauthenticatedSetuid allows, or undefined for any other server.
 */
export function openSandboxWarning(
  settings: Settings,
  reach: string | undefined,
): string | undefined {
  if (reach === undefined || !openSetuid(settings, reach)) return undefined;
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
