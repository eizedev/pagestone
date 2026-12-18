// What GET /readyz answers: whether the server takes renders now. A server that listens has read
// its settings, since it does not start on a wrong one; it is ready once its browser started and
// passed its check, and until it shuts down. A full wait list leaves it ready (decision on #31):
// taking a full server out of a load balancer would push its load onto the rest. With OpenID
// Connect issuers it also needs the keys of at least one of them (decision on #35): one provider
// that is down does not take the whole server out, and the answer names the issuers not loaded.

/** What readiness depends on, as the server keeps it. */
export interface ReadyState {
  /** Whether the print engine started and passed its check. */
  browserStarted: boolean;
  /** Whether the server stops: it takes no new connection and finishes what it has. */
  stopping: boolean;
  /** The configured issuers, if any: how many, and those whose keys are not loaded. */
  readonly issuers?: { readonly size: number; notLoaded(): string[] } | undefined;
}

/** Why the server does not take renders, in fixed words, or undefined when it does. */
export function notReadyBecause(state: Readonly<ReadyState>): string | undefined {
  if (state.stopping) return "The server is shutting down.";
  if (!state.browserStarted) return "The browser has not started yet.";
  const { issuers } = state;
  if (issuers !== undefined && issuers.size > 0 && issuers.notLoaded().length === issuers.size) {
    return "No issuer's keys have been read yet.";
  }
  return undefined;
}
