// How a test waits for something that happens on its own time: a job that finishes, a log line,
// a page Chromium opens. One place, so every wait has the same limit and the same message.

/** How long a wait lasts at most: room for a loaded runner; it costs time only when it fails. */
const WAIT_MS = 5000;
/** How often the condition is asked. */
const STEP_MS = 10;

/**
 * What `find` returns once it is neither undefined nor false (null, 0 and "" count as found), asked
 * every few milliseconds; throws "never: <what>" after WAIT_MS. A condition that returns a boolean
 * waits until it is true. The deadline is checked between calls: a `find` that hangs is not cut.
 * A `what` given as a function is read when the wait fails, so it can name what was there instead.
 */
export async function waitFor<T>(
  what: string | (() => string),
  find: () => T | undefined | false | Promise<T | undefined | false>,
): Promise<T> {
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const found = await find();
    if (found !== undefined && found !== false) return found;
    if (Date.now() >= deadline) {
      throw new Error(`never: ${typeof what === "string" ? what : what()}`);
    }
    await new Promise((resolve) => setTimeout(resolve, STEP_MS));
  }
}
