// What GET /readyz answers: whether the server takes renders now. A server that listens has read
// its settings, since it does not start on a wrong one; it is ready once its browser started and
// passed its check. Two states are still open on #31, and slot in here once they are decided: a
// full wait list (#33) and a server that shuts down.

/** What readiness depends on, as the server keeps it. */
export interface ReadyState {
  /** Whether the print engine started and passed its check. */
  browserStarted: boolean;
}

/** Why the server does not take renders, or undefined when it does. */
export function notReadyBecause(state: Readonly<ReadyState>): string | undefined {
  return state.browserStarted ? undefined : "The browser has not started yet.";
}
