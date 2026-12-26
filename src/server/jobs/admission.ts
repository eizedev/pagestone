// What a new job must pass before it is created (jobs.ts): the limits of the jobs. A body is read
// into memory before its job is created, so the requests being read count as waiting jobs; how many
// the server reads at once is bounded as for every route that reads a render request (reading.ts).
import type { JobSettings } from "../../engine/index.ts";
import { busy } from "../problem.ts";
import type { Renderer } from "../render.ts";
import { retryAfter } from "../render-times.ts";
import { REMOVE_HINT } from "./problems.ts";
import type { Receiving } from "../reading.ts";
import type { JobRecord } from "./store.ts";

/** Seconds from `now` until `at`, at least 1, as Retry-After takes them. */
const secondsUntil = (at: number, now: number) => String(Math.max(1, Math.ceil((at - now) / 1000)));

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
 * `receiving` counts wait as jobs do once they are created. `removed` are the bytes of PDFs whose
 * job is gone while a download still reads them (room.ts).
 */
export function checkLimits(
  { settings, renderer, now }: Limits,
  owner: string,
  all: readonly JobRecord[],
  {
    linked = false,
    receiving,
    removed = 0,
  }: { linked?: boolean; receiving?: Receiving; removed?: number } = {},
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
  if (stored.reduce((sum, job) => sum + (job.bytes ?? 0), removed) >= maxStoredBytes) {
    throw busy(
      "The stored PDFs take all of jobs.maxStoredBytes.",
      secondsUntil(freed(stored), now),
      REMOVE_HINT,
    );
  }
}
