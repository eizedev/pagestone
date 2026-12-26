// The room of the stored PDFs, jobs.maxStoredBytes: a PDF takes its bytes before it is written, so
// jobs that finish at the same time never pass the limit together.
import type { JobRecord } from "./store.ts";

export class StoredRoom {
  readonly #limit: number;
  /** The bytes of each PDF being written, by its job, until the job's record says them. */
  readonly #writing = new Map<string, number>();

  constructor(limit: number) {
    this.#limit = limit;
  }

  /**
   * Takes room for the `bytes` of job `id` beside the jobs `all` reads, and returns the function
   * that ends it once the job's record holds its bytes, or its PDF was not kept; undefined when
   * there is no room.
   */
  async take(
    id: string,
    bytes: number,
    all: () => Promise<readonly JobRecord[]>,
  ): Promise<(() => void) | undefined> {
    // by job, so a PDF written meanwhile counts once, whether its record says its bytes yet or not
    const taken = new Map(this.#writing);
    for (const job of await all()) if (job.bytes !== undefined) taken.set(job.id, job.bytes);
    for (const [job, size] of this.#writing) taken.set(job, size);
    let sum = bytes;
    for (const size of taken.values()) sum += size;
    if (sum > this.#limit) return undefined;
    // in the same turn as the check, so two that finish at once see each other
    this.#writing.set(id, bytes);
    return () => this.#writing.delete(id);
  }
}
