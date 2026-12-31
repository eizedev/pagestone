// The bound on the request bodies a route reads and holds at once. A body is read into memory, up
// to limits.requestBytes, before the request can wait for a slot or become a job, so a refused
// request is not read but every admitted one holds its body: on the render routes (routes.ts)
// until the answer is written and the work for it has ended, through the wait and the render; on /v1/jobs (jobs/jobs.ts) until
// the job is created. Each holds at most as many as the server renders and lets wait. The MCP
// endpoint (mcp/route.ts) counts its own, with one more whose call learns the server is busy
// (docs/reference/operations.md#the-defaults-and-their-reasons).
import { busy } from "./problem.ts";
import type { Renderer } from "./render.ts";
import { retryAfter } from "./render-times.ts";

/** The requests a route reads or holds now, in all and by owner. */
export class Receiving {
  readonly #byOwner = new Map<string, number>();
  #total = 0;

  /** How many are read or held. */
  get total(): number {
    return this.#total;
  }

  /** How many of `owner`'s are read or held. */
  of(owner: string): number {
    return this.#byOwner.get(owner) ?? 0;
  }

  /** Counts one of `owner`'s, and returns the function that stops counting it, once. */
  add(owner: string): () => void {
    this.#total += 1;
    this.#byOwner.set(owner, this.of(owner) + 1);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.#total -= 1;
      const left = this.of(owner) - 1;
      if (left > 0) this.#byOwner.set(owner, left);
      else this.#byOwner.delete(owner);
    };
  }
}

/**
 * Refuses one more request with 429 and Retry-After when `receiving` counts as many as the server
 * renders and lets wait; `what` names the requests in the problem's detail, such as "job requests".
 * With an `owner`, also when half of them are theirs, so one caller leaves room for the others.
 */
export function checkReading(
  renderer: Renderer,
  receiving: Receiving,
  what: string,
  owner?: string,
): void {
  const { slots, settings, times } = renderer;
  const most = slots.count + settings.concurrency.waitList;
  const theirs = owner === undefined ? 0 : receiving.of(owner);
  if (receiving.total >= most || theirs >= Math.max(1, Math.floor(most / 2))) {
    throw busy(
      `The server reads as many ${what} at once as it renders and lets wait.`,
      retryAfter(times.waitMs(0, slots.count, slots.full)),
    );
  }
}

/** The requests the render routes of each server read or hold now, made at their first request. */
const renders = new WeakMap<Renderer, Receiving>();

/** The requests the render routes of the server of `renderer` read or hold now (routes.ts). */
export function rendersHeld(renderer: Renderer): Receiving {
  let receiving = renders.get(renderer);
  if (receiving === undefined) {
    receiving = new Receiving();
    renders.set(renderer, receiving);
  }
  return receiving;
}
