// What a new job must pass before it is created (jobs.ts): the limits of the jobs, and the bound
// on the job requests whose bodies the server reads now. A body is read into memory before its job
// is created, so the requests being read count as waiting jobs, and the server reads at most as
// many at once as it renders and lets wait: as many as the render routes, and as the MCP endpoint,
// hold each (docs/reference/operations.md#the-defaults-and-their-reasons).
import type { JobSettings } from "../../engine/index.ts";
import { busy } from "../problem.ts";
import type { Renderer } from "../render.ts";
import { retryAfter } from "../render-times.ts";
import { REMOVE_HINT } from "./problems.ts";
import type { JobRecord } from "./store.ts";

/** Seconds from `now` until `at`, at least 1, as Retry-After takes them. */
const secondsUntil = (at: number, now: number) => String(Math.max(1, Math.ceil((at - now) / 1000)));

/** The requests of new jobs being read, in all and by owner. */
export class Receiving {
  readonly #byOwner = new Map<string, number>();
  #total = 0;

  /** How many are being read. */
  get total(): number {
    return this.#total;
  }

  /** How many of `owner`'s are being read. */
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

/** What the checks read: the jobs' settings, the renderer's slots and times, and the time now. */
export interface Limits {
  readonly settings: JobSettings;
  readonly renderer: Renderer;
  readonly now: number;
}

/** The seconds until a slot comes free, when a waiting job starts and frees its place. */
function untilSlot({ slots, times }: Renderer): string {
  return retryAfter(times.waitMs(0, slots.count, slots.full));
}

/**
 * Refuses a new job of `owner` past a limit, with when to try again. A linked PDF counts against
 * jobs.maxLinkedPerOwner instead of jobs.maxPerOwner and not against jobs.maxQueued; the requests
 * `receiving` counts wait as jobs do once they are created.
 */
export function checkLimits(
  { settings, renderer, now }: Limits,
  owner: string,
  all: readonly JobRecord[],
  { linked = false, receiving }: { linked?: boolean; receiving?: Receiving } = {},
): void {
  const { maxPerOwner, maxLinkedPerOwner, maxQueued, maxStoredBytes, timeoutMs } = settings;
  // a job that runs or waits frees its room at the latest after its time limit; a finished one
  // when it expires; requests being read are jobs in a moment: try again soon
  const freed = (jobs: readonly JobRecord[]) =>
    jobs.length === 0 ? now : Math.min(...jobs.map((job) => job.expiresAt ?? now + timeoutMs));
  // the jobs and the linked PDFs of an owner are counted apart, each against its own setting
  const own = all.filter((job) => job.owner === owner && (job.linked === true) === linked);
  const most = linked ? maxLinkedPerOwner : maxPerOwner;
  if (own.length + (receiving?.of(owner) ?? 0) >= most) {
    throw busy(
      linked
        ? `The caller holds ${String(most)} linked PDFs, the most jobs.maxLinkedPerOwner allows.`
        : `The caller holds ${String(most)} jobs, the most jobs.maxPerOwner allows.`,
      secondsUntil(freed(own), now),
      REMOVE_HINT,
    );
  }
  const queued = all.filter((job) => job.state === "queued");
  // a render whose caller waits does not wait in the job list, so its length does not refuse it
  if (!linked && queued.length + (receiving?.total ?? 0) >= maxQueued) {
    throw busy(
      `${String(maxQueued)} jobs wait already, the most jobs.maxQueued allows.`,
      untilSlot(renderer),
    );
  }
  const stored = all.filter((job) => job.bytes !== undefined);
  if (stored.reduce((sum, job) => sum + (job.bytes ?? 0), 0) >= maxStoredBytes) {
    throw busy(
      "The stored PDFs take all of jobs.maxStoredBytes.",
      secondsUntil(freed(stored), now),
      REMOVE_HINT,
    );
  }
}

/** Refuses a new job when the server reads as many job bodies as it renders and lets wait. */
export function checkReading(renderer: Renderer, receiving: Receiving): void {
  const { slots, settings } = renderer;
  if (receiving.total >= slots.count + settings.concurrency.waitList) {
    throw busy(
      "The server reads as many job requests at once as it renders and lets wait.",
      untilSlot(renderer),
    );
  }
}
