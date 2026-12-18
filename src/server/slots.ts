// The places to render in: a render waits for a free one, in the order the renders came. One place
// and a wait list without a bound until #33 sets both from the server's memory and adds the answer
// 429 for a full list. A waiting render leaves the list when its signal aborts: its time ran out,
// or its caller went away.

export class Slots {
  readonly #count: number;
  #busy = 0;
  /** What starts each waiting render, first come first. */
  readonly #waiting: (() => void)[] = [];

  constructor(count: number) {
    this.#count = count;
  }

  /**
   * Takes a place, once one is free, and resolves with the function that gives it back; rejects
   * with the signal's reason when the signal aborts first.
   */
  take(signal: AbortSignal): Promise<() => void> {
    signal.throwIfAborted();
    if (this.#busy < this.#count) return Promise.resolve(this.#taken());
    return new Promise((resolve, reject) => {
      const waiting = () => {
        signal.removeEventListener("abort", leave);
        resolve(this.#taken());
      };
      const leave = () => {
        this.#waiting.splice(this.#waiting.indexOf(waiting), 1);
        reject(signal.reason as Error);
      };
      signal.addEventListener("abort", leave, { once: true });
      this.#waiting.push(waiting);
    });
  }

  /** A place taken, and the function that gives it back to the next in the list, once. */
  #taken(): () => void {
    this.#busy += 1;
    let given = false;
    return () => {
      if (given) return;
      given = true;
      this.#busy -= 1;
      this.#waiting.shift()?.();
    };
  }
}
