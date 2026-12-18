// The download keys of the PDFs the MCP tools link (docs/reference/mcp.md#the-pdf): a resource_link
// is opened by the user's client or browser, which has no token, so its address carries a key of
// its own instead. A key is 256 random bits, kept only as its hash, valid for DOWNLOAD_KEY_MS and
// never past its job's end; removing the job removes its keys at once. A key goes into no log.
import { createHash, randomBytes } from "node:crypto";

/** How long a download key is valid: an hour, the time a user takes to open a link they asked for. */
export const DOWNLOAD_KEY_MS = 60 * 60 * 1000;

/** The most keys of one job: a client that asks get_job again and again pushes out its own keys. */
const KEYS_PER_JOB = 3;

/** The most keys kept at once, a last bound: KEYS_PER_JOB per job fits far below it. */
const MAX_KEYS = 10_000;

const hashOf = (key: string) => createHash("sha256").update(key).digest("base64url");

export class DownloadKeys {
  /** The job and the end of each key, by the key's hash. */
  readonly #keys = new Map<string, { readonly id: string; readonly until: number }>();
  readonly #now: () => number;

  constructor(now: () => number) {
    this.#now = now;
  }

  /** A new key for the PDF of job `id`, valid until DOWNLOAD_KEY_MS from now or `end`. */
  issue(id: string, end = Number.POSITIVE_INFINITY): { key: string; until: number } {
    this.#sweep();
    // the oldest key of the job gives way, and past MAX_KEYS the oldest of all: get_job makes a new one
    const own = [...this.#keys].filter(([, entry]) => entry.id === id);
    if (own.length >= KEYS_PER_JOB) this.#keys.delete(own[0]?.[0] ?? "");
    if (this.#keys.size >= MAX_KEYS) this.#keys.delete(this.#keys.keys().next().value ?? "");
    const key = randomBytes(32).toString("base64url");
    const until = Math.min(this.#now() + DOWNLOAD_KEY_MS, end);
    this.#keys.set(hashOf(key), { id, until });
    return { key, until };
  }

  /** The job a valid key opens, or undefined. */
  resolve(key: string): string | undefined {
    const entry = this.#keys.get(hashOf(key));
    if (entry === undefined || entry.until <= this.#now()) return undefined;
    return entry.id;
  }

  /** Forgets every key of job `id`: it was removed. */
  forget(id: string): void {
    for (const [hash, entry] of this.#keys) if (entry.id === id) this.#keys.delete(hash);
  }

  #sweep(): void {
    const now = this.#now();
    for (const [hash, entry] of this.#keys) if (entry.until <= now) this.#keys.delete(hash);
  }
}
