// The places to render in (#33). A slot is one render: its template worker and its browser page
// together, so the slots together must fit in the container's memory (capacity.ts). A render
// waits for a free slot in a wait list that is fair per caller: callers take turns, so one script
// that sends many requests does not hold up everyone else. A request that holds its connection
// counts against the wait list's bounds, limits.concurrency.waitList in all and
// limits.concurrency.waitPerCaller per caller; past one it is refused at once. A job waits
// without a connection and is bounded by the jobs' own limits instead (jobs/jobs.ts), but takes
// its turn in the same list. A waiting render leaves the list when its signal aborts: its time
// ran out, or its caller went away or cancelled it.

/** The bounds of the slots and their wait list. */
export interface SlotLimits {
  /** Renders at the same time. */
  readonly count: number;
  /** Requests with a connection that may wait for a slot. */
  readonly waitList: number;
  /** How many of those may come from one caller. */
  readonly waitPerCaller: number;
}

/** Why a request with a connection may not wait: the wait list is full, or the caller's share of it. */
export class WaitListFull extends Error {
  /** Which bound it met. */
  readonly bound: "waitList" | "waitPerCaller";

  constructor(bound: "waitList" | "waitPerCaller", limit: number) {
    super(
      bound === "waitList"
        ? `${String(limit)} requests wait already, the most limits.concurrency.waitList allows.`
        : `The caller has ${String(limit)} requests waiting, the most limits.concurrency.waitPerCaller allows.`,
    );
    this.name = "WaitListFull";
    this.bound = bound;
  }
}

/** How a render asks for a slot. */
export interface Ask {
  /** Who asks: the turns of the wait list go by caller. */
  readonly caller: string;
  /** Whether it holds a connection and counts against the wait list's bounds; a job does not. */
  readonly bounded: boolean;
}

/** A render that waits: who asked, whether it counts against the bounds, and what starts it. */
interface Waiter {
  readonly bounded: boolean;
  readonly start: () => void;
}

export class Slots {
  readonly #limits: SlotLimits;
  #busy = 0;
  /** The waiting renders of each caller, first come first; the callers in the order of their turns. */
  readonly #queues = new Map<string, Waiter[]>();

  constructor(limits: SlotLimits) {
    this.#limits = limits;
  }

  /** How many renders run at the same time, at most. */
  get count(): number {
    return this.#limits.count;
  }

  /** How many renders wait now, with or without a connection. */
  get waiting(): number {
    let all = 0;
    for (const queue of this.#queues.values()) all += queue.length;
    return all;
  }

  /** Whether a render asked for now would have to wait. */
  get full(): boolean {
    return this.#busy >= this.#limits.count;
  }

  /**
   * Takes a slot, once it is this caller's turn and one is free, and resolves with the function
   * that gives it back. Throws a WaitListFull at once for a bounded render past a bound of the
   * wait list; rejects with the signal's reason when the signal aborts first.
   */
  take(signal: AbortSignal, { caller, bounded }: Ask): Promise<() => void> {
    signal.throwIfAborted();
    // a free slot means nobody waits: a slot that comes free starts the next waiter at once
    if (!this.full) return Promise.resolve(this.#taken());
    if (bounded) this.admit(caller);
    return new Promise((resolve, reject) => {
      const waiter: Waiter = {
        bounded,
        start: () => {
          signal.removeEventListener("abort", leave);
          resolve(this.#taken());
        },
      };
      const leave = () => {
        this.#remove(caller, waiter);
        reject(signal.reason as Error);
      };
      signal.addEventListener("abort", leave, { once: true });
      const queue = this.#queues.get(caller);
      if (queue === undefined) this.#queues.set(caller, [waiter]);
      else queue.push(waiter);
    });
  }

  /**
   * How many renders would start before one `caller` asks for now: its own that wait, and of each
   * other caller as many as take their turns before it, one per round.
   */
  ahead(caller: string): number {
    const own = this.#queues.get(caller)?.length ?? 0;
    let others = 0;
    for (const [other, queue] of this.#queues) {
      if (other !== caller) others += Math.min(queue.length, own + 1);
    }
    return own + others;
  }

  /**
   * Throws a WaitListFull when a bounded render of `caller` asked for now would have to wait and
   * the wait list has no room for it. A request asks before its body is read, and again when it
   * takes a slot.
   */
  admit(caller: string): void {
    if (!this.full) return;
    const { waitList, waitPerCaller } = this.#limits;
    let all = 0;
    for (const queue of this.#queues.values()) {
      all += queue.filter((waiter) => waiter.bounded).length;
    }
    if (all >= waitList) throw new WaitListFull("waitList", waitList);
    const own = (this.#queues.get(caller) ?? []).filter((waiter) => waiter.bounded).length;
    if (own >= waitPerCaller) throw new WaitListFull("waitPerCaller", waitPerCaller);
  }

  #remove(caller: string, waiter: Waiter): void {
    const queue = this.#queues.get(caller);
    if (queue === undefined) return;
    const index = queue.indexOf(waiter);
    if (index >= 0) queue.splice(index, 1);
    if (queue.length === 0) this.#queues.delete(caller);
  }

  /** A slot taken, and the function that gives it back to the caller whose turn it is, once. */
  #taken(): () => void {
    this.#busy += 1;
    let given = false;
    return () => {
      if (given) return;
      given = true;
      this.#busy -= 1;
      this.#next()?.start();
    };
  }

  /** The first waiter of the caller whose turn it is; that caller then goes to the end of the turns. */
  #next(): Waiter | undefined {
    const first = this.#queues.entries().next();
    if (first.done === true) return undefined;
    const [caller, queue] = first.value;
    const waiter = queue.shift();
    this.#queues.delete(caller);
    if (queue.length > 0) this.#queues.set(caller, queue);
    return waiter;
  }
}
