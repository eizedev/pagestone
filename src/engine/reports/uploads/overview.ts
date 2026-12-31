// What the lists read of the store: every report with its newest version only, and what a list shows
// of it while there is room. Reading it takes a file per name, so callers at the same time share one
// reading, and the memory it takes does not grow with their number.
import type { Found } from "./store.ts";
import { inTurns } from "./turns.ts";

/** The most characters of what the lists show of all reports together. */
const LISTED = 8 * 1024 * 1024;

/** One reading at a time, for everyone who asked before it began. */
export class Shared<T> {
  readonly #read: () => Promise<T>;
  #running: Promise<T> | undefined;
  #next: Promise<T> | undefined;

  constructor(read: () => Promise<T>) {
    this.#read = read;
  }

  /** What a reading finds that begins now or later, so it holds what the caller changed before. */
  get(): Promise<T> {
    if (this.#running === undefined) return this.#start();
    this.#next ??= this.#running
      .catch(() => undefined)
      .then(() => {
        this.#next = undefined;
        // one that somebody else began since then is late enough
        return this.#running ?? this.#start();
      });
    return this.#next;
  }

  #start(): Promise<T> {
    const running = this.#read().finally(() => {
      this.#running = undefined;
    });
    this.#running = running;
    return running;
  }
}

/** The summaries kept so far; the largest go first, so a few large ones push out no usual one. */
class Summaries {
  #kept: { readonly report: NonNullable<Found["report"]>; readonly size: number }[] = [];
  #size = 0;

  add(report: NonNullable<Found["report"]>): void {
    const size = JSON.stringify(report.listed ?? null).length;
    this.#kept.push({ report, size });
    this.#size += size;
    if (this.#size > 2 * LISTED) this.trim();
  }

  /** Drops the largest until the rest has room. */
  trim(): void {
    this.#kept.sort((a, b) => a.size - b.size);
    while (this.#size > LISTED) {
      const largest = this.#kept.pop();
      if (largest === undefined) return;
      Reflect.deleteProperty(largest.report, "listed");
      this.#size -= largest.size;
    }
  }
}

/** The reports `names`, each found by `find`, as the lists need them. */
export async function overviewOf(
  names: readonly string[],
  find: (name: string) => Promise<Found>,
): Promise<Found[]> {
  const summaries = new Summaries();
  const all = await inTurns(names, async (name) => {
    const found = await find(name);
    if (found.report === undefined) return found;
    const { listed, ...rest } = found.report;
    const report = { ...rest, versions: rest.versions.slice(-1) };
    if (report.trashedAt !== undefined) return { ...found, report };
    const shown = { ...report, listed };
    summaries.add(shown);
    return { ...found, report: shown };
  });
  summaries.trim();
  return all;
}
