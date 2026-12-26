// The room of the stored PDFs, jobs.maxStoredBytes: a PDF takes its bytes before it is written, so
// jobs that finish at the same time never pass the limit together, and keeps them until its last
// download ends, as the system frees the file only then, also when its job is gone.
import type { JobRecord, StoredResult } from "./store.ts";

export class StoredRoom {
  readonly #limit: number;
  /** The bytes of each PDF being written, by its job, until the job's record says them. */
  readonly #writing = new Map<string, number>();
  /** The bytes of each PDF being downloaded, by its job, and how many downloads read it. */
  readonly #reading = new Map<string, { readonly bytes: number; downloads: number }>();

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
    const jobs = await all();
    for (const job of jobs) if (job.bytes !== undefined) taken.set(job.id, job.bytes);
    for (const [job, size] of this.#writing) taken.set(job, size);
    let sum = bytes + this.removed(jobs);
    for (const size of taken.values()) sum += size;
    if (sum > this.#limit) return undefined;
    // in the same turn as the check, so two that finish at once see each other
    this.#writing.set(id, bytes);
    return () => this.#writing.delete(id);
  }

  /** Counts the PDF of job `id` until this download of it ends, and returns the download. */
  download(id: string, result: StoredResult): StoredResult {
    const reading = this.#reading.get(id) ?? { bytes: result.bytes, downloads: 0 };
    reading.downloads += 1;
    this.#reading.set(id, reading);
    result.stream.once("close", () => {
      reading.downloads -= 1;
      if (reading.downloads === 0) this.#reading.delete(id);
    });
    return result;
  }

  /** The bytes of the PDFs still being downloaded whose job is none of `jobs` any more. */
  removed(jobs: readonly JobRecord[]): number {
    const left = new Map(this.#reading);
    for (const { id } of jobs) left.delete(id);
    return [...left.values()].reduce((sum, { bytes }) => sum + bytes, 0);
  }
}
