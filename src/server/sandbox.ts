// The print browser's sandbox level on a server (decision 0008). A server whose browser may print
// without the seccomp-bpf filter (browser.sandbox setuid) does not start without sign-in beyond
// loopback, unless the operator also sets server.allowUnauthenticatedSetuid: anyone who reaches
// such a server could hand that browser what to print. With that setting it starts, and warns at
// its start and again every hour, so the choice stays in the log. Webhooks on such a server stay
// refused (webhooks/start.ts). Once the browser started, a server at the level setuid warns of a
// missing filter (readiness.ts).
import { docsLink, sitePage, type Branding, type Settings } from "../engine/index.ts";
import type { Log } from "./log.ts";

/** How often a server open to anyone with a lowered sandbox repeats its warning: every hour. */
const OPEN_SETUID_REMINDER_MS = 3_600_000;

/** Where an open server and the setting that allows it with a lowered sandbox are explained. */
const OPEN_DOCS = "reference/rest-api.md#running-without-sign-in";

/** Whether the browser may print without its filter on a server open to anyone (`open`). */
const openSetuid = (settings: Settings, open: boolean) =>
  open && settings.browser.sandbox === "setuid";

/**
 * Why the server does not start with its browser's sandbox lowered on a server open to anyone, or
 * undefined: one without sign-in that listens beyond loopback (`open`, on `host`), and without
 * server.allowUnauthenticatedSetuid. It names the three ways out.
 */
export function openSandboxProblem(
  settings: Settings,
  branding: Branding,
  { open, host }: { open: boolean; host: string },
): string | undefined {
  if (!openSetuid(settings, open) || settings.server.allowUnauthenticatedSetuid) return undefined;
  const see = (page: string) => {
    const link = docsLink(branding, sitePage(page));
    return link === undefined ? "" : ` (${link})`;
  };
  return (
    `browser.sandbox is setuid without sign-in, and ${host} may be reached from other machines: ` +
    "anyone who reaches the server could have a browser print that may run without the " +
    `seccomp-bpf filter of system calls. Set auth.tokens or auth.issuers${see("reference/tokens.md")}, ` +
    "listen on 127.0.0.1, or accept it with server.allowUnauthenticatedSetuid set to true" +
    `${see(OPEN_DOCS)}.`
  );
}

/**
 * The warning of a server that is open to anyone with its sandbox lowered, as
 * server.allowUnauthenticatedSetuid allows, or undefined for any other server.
 */
export function openSandboxWarning(
  settings: Settings,
  { open, host }: { open: boolean; host: string },
): string | undefined {
  if (!openSetuid(settings, open)) return undefined;
  return (
    `The server runs without sign-in on ${host} with browser.sandbox setuid, as ` +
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
