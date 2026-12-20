// What the engine remembers of a browser that did not start. Without it, every job after a failed
// start launched Chromium again: a host with a missing browser or a blocked sandbox started one
// Chromium per request and failed each time. A browser the start check refused (`browser-unsafe`) stays
// refused: its switches come from the engine and the launcher, which do not change while the
// process runs. After any other failure, jobs fail at once with the same error for a while, and
// the wait doubles with each failure in a row, up to a minute, so a host that was fixed, such as
// one where the browser was installed, prints again within that minute.
import { PdfEngineError } from "../pdf-engine.ts";

/**
 * How long jobs fail at once after the first failed start, in ms.
 * @internal exported for its tests
 */
export const FIRST_WAIT_MS = 1_000;
/**
 * The longest wait, in ms.
 * @internal exported for its tests
 */
export const LONGEST_WAIT_MS = 60_000;

export class StartFailures {
  readonly #now: () => number;
  #error: Error | undefined;
  #until = 0;
  #inARow = 0;

  /** `now` is the clock in milliseconds; tests pass their own. */
  constructor(now: () => number = () => performance.now()) {
    this.#now = now;
  }

  /** Throws the last start's error while the engine waits, or for good after `browser-unsafe`. */
  check(): void {
    if (this.#error !== undefined && this.#now() < this.#until) throw this.#error;
  }

  failed(error: unknown): void {
    this.#error = error instanceof Error ? error : new Error(String(error));
    if (error instanceof PdfEngineError && error.code === "browser-unsafe") {
      this.#until = Number.POSITIVE_INFINITY;
      return;
    }
    this.#until = this.#now() + Math.min(FIRST_WAIT_MS * 2 ** this.#inARow, LONGEST_WAIT_MS);
    this.#inARow += 1;
  }

  started(): void {
    this.#error = undefined;
    this.#inARow = 0;
  }
}
