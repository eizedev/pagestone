// What GET /readyz answers: whether the server takes renders now. A server that listens has read
// its settings, since it does not start on a wrong one; it is ready once its browser started and
// passed its check, and until it shuts down, except while the engine has a browser start or a job
// that ran past its time and goes on. A full wait list leaves it ready (decision on #31):
// taking a full server out of a load balancer would push its load onto the rest.

/** What readiness depends on, as the server keeps it. */
export interface ReadyState {
  /** Whether the print engine started and passed its check. */
  browserStarted: boolean;
  /** Whether the server stops: it takes no new connection and finishes what it has. */
  stopping: boolean;
  /** Whether the print engine has a browser start or a job that ran past its time and goes on. */
  readonly engineStuck: () => boolean;
}

/** Why the server does not take renders, in fixed words, or undefined when it does. */
export function notReadyBecause(state: Readonly<ReadyState>): string | undefined {
  if (state.stopping) return "The server is shutting down.";
  if (!state.browserStarted) return "The browser has not started yet.";
  return state.engineStuck() ? "The browser has work that ran past its time limit." : undefined;
}
