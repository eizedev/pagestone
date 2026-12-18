// The concurrency settings of the REST server (#33): how many renders run at once and how many
// requests may wait for one. The table of every setting is settings.ts; the server's slots and
// wait list use these (src/server/capacity.ts, src/server/slots.ts).

/** How many renders the REST server runs at once, and how many requests may wait for one. */
export interface ConcurrencySettings {
  /** Renders at the same time; 0 for as many as fit in the container (capacity.ts). */
  readonly slots: number;
  /** Requests with a connection that may wait for a slot. */
  readonly waitList: number;
  /** How many of those may come from one caller. */
  readonly waitPerCaller: number;
}

/**
 * The concurrency of the REST server without a setting: the slots that fit in the container, and
 * a short wait list (docs/reference/operations.md#capacity). A waiting request holds its body in
 * memory, up to limits.requestBytes, so the list stays short; a caller who meets its end learns
 * at once when to come back.
 */
export const CONCURRENCY_DEFAULTS: ConcurrencySettings = {
  slots: 0,
  waitList: 4,
  waitPerCaller: 2,
};

/** Where the concurrency settings are explained. */
export const CONCURRENCY_DOCS = "reference/operations.md#capacity";
