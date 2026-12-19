// What GET /readyz answers: whether the server takes renders now. A server that listens has read
// its settings, since it does not start on a wrong one; it is ready once its browser started and
// passed its check, and until it shuts down, except while the engine has a browser start or a job
// that ran past its time and goes on. A full wait list leaves it ready (decision on #31):
// taking a full server out of a load balancer would push its load onto the rest. With OpenID
// Connect issuers and no static token, it also needs the keys of at least one issuer (decision on
// #35): one provider that is down does not take the whole server out, and a server whose static
// tokens still sign in stays ready. The answer counts the issuers not loaded, without naming them:
// /readyz is open, and the issuers' addresses are the operator's. The start of the browser, which
// makes a listening server ready, is here too, and the ready line names the layers of its sandbox.

import { describeError, type SandboxLayers } from "../engine/index.ts";
import { installProblem } from "./browser.ts";
import type { Routes } from "./routes.ts";

/** What readiness depends on, as the server keeps it. */
/** The health probes: they write no log line, and their Host and Origin are not checked. */
export const PROBES: ReadonlySet<string> = new Set(["/healthz", "/readyz"]);

export interface ReadyState {
  /** Whether the print engine started and passed its check. */
  browserStarted: boolean;
  /** Whether the server stops: it takes no new connection and finishes what it has. */
  stopping: boolean;
  /** Whether the print engine has a browser start or a job that ran past its time and goes on. */
  readonly engineStuck: () => boolean;
  /** The configured issuers, if any: how many, and those whose keys are not loaded. */
  readonly issuers?: { readonly size: number; notLoaded(): string[] } | undefined;
  /** Whether a static token can sign in, so callers have a way in without the issuers. */
  readonly staticTokens?: boolean;
}

/** The state of a server that starts: not ready until its browser passed its check. */
export function startingState(
  engine: { stuck(): boolean },
  signIn: Pick<ReadyState, "issuers" | "staticTokens">,
): ReadyState {
  return { browserStarted: false, stopping: false, engineStuck: () => engine.stuck(), ...signIn };
}

/** Why the server does not take renders, in fixed words, or undefined when it does. */
export function notReadyBecause(state: Readonly<ReadyState>): string | undefined {
  if (state.stopping) return "The server is shutting down.";
  if (!state.browserStarted) return "The browser has not started yet.";
  if (state.engineStuck()) return "The browser has work that ran past its time limit.";
  const { issuers } = state;
  const noneLoaded = issuers !== undefined && issuers.notLoaded().length === issuers.size;
  if (noneLoaded && issuers.size > 0 && state.staticTokens !== true) {
    return "No issuer's keys have been read yet.";
  }
  return undefined;
}

/**
 * The browser's start on a listening server, after `prepare` made sure it is installed
 * (browser.ts): ready once it passed its check, or the server stopped and the reason why. A stop
 * asked for while it starts ends that start, with no failure to report.
 */
export function startBrowser(
  { engine, log, branding }: Routes,
  ready: ReadyState,
  stop: () => Promise<void>,
  prepare: () => Promise<void> = () => Promise.resolve(),
): { ready: Promise<void>; close: () => Promise<void> } {
  let stopping = false;
  const close = () => {
    stopping = true;
    if (!ready.stopping) log.write("info", "info", "not ready: the server stops");
    ready.stopping = true;
    return stop();
  };
  const started = prepare().then(async () => {
    // a stop asked for during an install starts no browser
    if (stopping) return undefined;
    await engine.start();
    // the layers are reported, not judged: a browser whose layers cannot be read still serves
    return engine.sandboxLayers().catch((): SandboxLayers => "unknown");
  });
  const settled = started.then(
    (sandbox) => {
      // a browser that started while the server stops makes it ready no more
      if (stopping) return;
      ready.browserStarted = true;
      log.write("info", "info", "ready: the browser started and passed its check", { sandbox });
    },
    async (error: unknown) => {
      if (stopping) return;
      const problem = installProblem(error) ?? describeError(error, branding);
      const msg = problem?.message ?? "The browser did not start.";
      log.write("error", "error", `The server stops: ${msg}`, { code: problem?.code }, true);
      // the reason the browser did not start, even if the stop fails as well
      await stop().catch(() => undefined);
      throw new Error(msg, { cause: error });
    },
  );
  return { ready: settled, close };
}
