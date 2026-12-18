// How long renders take on this server, from the last ones, those that hit the time limit too
// (#33, #277, #314). It answers
// two questions before a render starts: how long a request would wait for its turn, so a request
// that could not finish in time is refused at once, and when a refused caller should come back
// (Retry-After). The renders of a server differ in size, so the estimate is the mean of the last
// few, and a server that has finished none yet takes a typical render from the measurement
// (docs/reference/operations.md#capacity).

/** How many of the last renders the mean is taken over. */
const KEPT = 20;

/**
 * The time of a render before the server has finished one, in milliseconds: a report at the print
 * budget's defaults took 1.2 to 1.4 s on one CPU in the measurement
 * (docs/reference/operations.md#capacity), rounded up.
 */
const TYPICAL_RENDER_MS = 1500;

export class RenderTimes {
  readonly #last: number[] = [];

  /** Notes the time a render took, in milliseconds. */
  record(ms: number): void {
    this.#last.push(ms);
    if (this.#last.length > KEPT) this.#last.shift();
  }

  /**
   * Notes a render that hit its time limit after `ms`. It would have taken longer, and a render
   * that waited had less than the whole limit, so it counts as at least a mean render: a
   * timeout never lowers the mean.
   */
  recordTimedOut(ms: number): void {
    this.record(Math.max(ms, this.mean));
  }

  /** The mean time of the last renders, or the typical one before there are any. */
  get mean(): number {
    if (this.#last.length === 0) return TYPICAL_RENDER_MS;
    return this.#last.reduce((sum, ms) => sum + ms, 0) / this.#last.length;
  }

  /**
   * How long a render asked for now would wait for its turn, in milliseconds, with `waiting`
   * renders that start before it and `slots` slots, all busy: each round of `slots` renders takes
   * a mean render. Zero when a slot is free.
   */
  waitMs(waiting: number, slots: number, full: boolean): number {
    if (!full) return 0;
    return Math.ceil((waiting + 1) / slots) * this.mean;
  }
}

/** Milliseconds as the whole seconds of a Retry-After header: at least 1. */
export const retryAfter = (ms: number): string => String(Math.max(1, Math.ceil(ms / 1000)));
