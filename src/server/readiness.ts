// What GET /readyz answers: whether the server takes renders now. A server that listens has read
// its settings, since it does not start on a wrong one; it is ready once its browser started and
// passed its check, and until it shuts down. A full wait list leaves it ready (decision on #31):
// taking a full server out of a load balancer would push its load onto the rest.

/** What readiness depends on, as the server keeps it. */
export interface ReadyState {
  /** Whether the print engine started and passed its check. */
  browserStarted: boolean;
  /** Whether the server stops: it takes no new connection and finishes what it has. */
  stopping: boolean;
}

/** Why the server does not take renders, in fixed words, or undefined when it does. */
export function notReadyBecause(state: Readonly<ReadyState>): string | undefined {
  if (state.stopping) return "The server is shutting down.";
  return state.browserStarted ? undefined : "The browser has not started yet.";
}
