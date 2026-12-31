// The places for what costs memory with the uploaded reports: the lists and files the server sends, and
// the uploads it checks. The work itself takes them (reports.ts, changes.ts), so they count for every
// interface alike. A request keeps its place until it is over (../closed.ts), its caller gone or not, and
// has one of each kind at most.
import { busy } from "../problem.ts";
import { checkReading, Receiving } from "../reading.ts";
import type { Renderer } from "../render.ts";
import type { ReportCaller } from "./access.ts";

/** Who takes a place, and what runs a step once they left, and once their request is over. */
export type Holder = Pick<ReportCaller, "owner" | "onLeft" | "onOver">;

/** How many lists and files are on their way at once, and how many one caller may have there or waiting. */
const PLACES = 16;
const OF_ONE = 4;

/** How long one waits for a place: they are only held that long by callers who read slowly. */
const WAIT_MS = 10_000;

/** What ends the work for a caller who left: nobody reads it. */
const gone = () => new Error("The caller went away.");

/**
 * The places for lists and files. Each may take some MiB of memory until its caller has it, or
 * until it is read for one who left. The next
 * waits its turn: a list takes under a second, and many people opening one at the same time is no fault
 * of theirs.
 */
export class ReadingPlaces {
  readonly #callers = new Receiving();
  readonly #requests = new WeakSet<Holder>();
  readonly #waiting = new Set<() => void>();
  #taken = 0;

  /**
   * Takes a place for the request of `holder`, unless it has one, as soon as one is free. Refuses with
   * 429 and Retry-After when the caller has too many already, or when none gets free in time. Rejects
   * for a caller who left, at once and without a place, so no work runs that nobody waits for.
   */
  async take(holder: Holder): Promise<void> {
    if (this.#requests.has(holder)) return;
    if (this.#callers.of(holder.owner) >= OF_ONE) {
      throw busy("The server sends you as many lists and files of reports as it can at once.", "1");
    }
    this.#requests.add(holder);
    holder.onOver(this.#callers.add(holder.owner));
    let left = false;
    holder.onLeft(() => {
      left = true;
    });
    const assertHere = () => {
      if (left) throw gone();
    };
    assertHere();
    if (this.#taken >= PLACES) await this.#turn(holder);
    else this.#taken += 1;
    holder.onOver(() => {
      this.#free();
    });
    // who left just as they got the place
    assertHere();
  }

  /** Settles once a place is handed on to this caller; who leaves is out of the queue at once. */
  #turn(holder: Holder): Promise<void> {
    return new Promise((resolve, reject) => {
      const stop = (error: Error) => {
        if (!this.#waiting.delete(go)) return;
        clearTimeout(timer);
        reject(error);
      };
      const go = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        stop(busy("The server sends as many lists and files of reports as it can at once.", "1"));
      }, WAIT_MS);
      this.#waiting.add(go);
      holder.onLeft(() => {
        stop(gone());
      });
    });
  }

  /** Hands a place on to who waits longest, or frees it. */
  #free(): void {
    const [next] = this.#waiting;
    if (next === undefined) {
      this.#taken -= 1;
      return;
    }
    this.#waiting.delete(next);
    next();
  }
}

/** The places for uploads: as many as the server of `renderer` renders and lets wait, half for one caller. */
export class UploadPlaces {
  readonly #renderer: Renderer;
  readonly #receiving = new Receiving();
  readonly #requests = new WeakSet<Holder>();

  constructor(renderer: Renderer) {
    this.#renderer = renderer;
  }

  /** Takes a place for the request of `holder`, unless it has one, or refuses with 429 and Retry-After. */
  take(holder: Holder): void {
    if (this.#requests.has(holder)) return;
    checkReading(this.#renderer, this.#receiving, "uploads", holder.owner);
    this.#requests.add(holder);
    holder.onOver(this.#receiving.add(holder.owner));
  }
}
