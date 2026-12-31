// The room the uploaded reports take, old versions and the trash included, against the operator's
// limits. A server counts what it writes itself at once and reads the whole folder again now and
// then, so two servers on one folder may pass a limit by what they take in between: the limits protect
// the disk from a faulty script, they are no quota.
import type { Found } from "./store.ts";

/** The limits of the store. */
export interface StoreLimits {
  /** The bytes of all contents and states together. */
  readonly bytes: number;
  /** The names in use, the trash included. */
  readonly reports: number;
}

/** A new content has no room: over the limit `limit`. Nothing was changed. */
export class StoreFull extends Error {
  readonly limit: keyof StoreLimits;

  constructor(limit: keyof StoreLimits) {
    super(`The stored reports have reached the limit of their ${limit}.`);
    this.name = "StoreFull";
    this.limit = limit;
  }
}

/** How long a count of the whole folder holds. */
const COUNT_MS = 60_000;

/** What a name takes: whether it is somebody's, and the bytes of its files. */
export interface Taken {
  readonly inUse: boolean;
  readonly bytes: number;
}

/** The bytes of a report's contents; a content two versions share counts once. */
export const contentBytes = ({ report }: Found): number =>
  [...new Map(report?.versions.map(({ file, bytes }) => [file, bytes])).values()].reduce(
    (sum, bytes) => sum + bytes,
    0,
  );

/** Whether the name of `found` is somebody's, also when the report is damaged. */
export const inUse = ({ report, unread }: Found): boolean =>
  report !== undefined || unread !== undefined;

export class Usage {
  readonly #limits: StoreLimits;
  readonly #all: () => Promise<readonly Taken[]>;
  #bytes = 0;
  #reports = 0;
  #countedAt = -Infinity;
  #counting: Promise<void> | undefined;

  constructor(limits: StoreLimits, all: () => Promise<readonly Taken[]>) {
    this.#limits = limits;
    this.#all = all;
  }

  async #count(): Promise<void> {
    const taken = await this.#all();
    this.#bytes = taken.reduce((sum, { bytes }) => sum + bytes, 0);
    this.#reports = taken.filter((each) => each.inUse).length;
    this.#countedAt = performance.now();
  }

  /**
   * Takes room for a content and its state of `bytes`, of a report under a new name or not, and returns what gives
   * it back when the content was not kept. Throws a StoreFull.
   */
  async take(bytes: number, isNew: boolean): Promise<() => void> {
    if (performance.now() - this.#countedAt > COUNT_MS) {
      this.#counting ??= this.#count().finally(() => (this.#counting = undefined));
      await this.#counting;
    }
    const reports = isNew ? 1 : 0;
    if (this.#bytes + bytes > this.#limits.bytes) throw new StoreFull("bytes");
    if (isNew && this.#reports >= this.#limits.reports) throw new StoreFull("reports");
    // in the same turn as the check, so two uploads at once see each other
    this.#bytes += bytes;
    this.#reports += reports;
    return () => {
      this.#bytes -= bytes;
      this.#reports -= reports;
    };
  }

  /** Gives back the room of a content that was removed. */
  free(bytes: number): void {
    this.#bytes -= bytes;
  }

  /** Gives back the room of a name that is free again. */
  freeName(): void {
    this.#reports -= 1;
  }
}
