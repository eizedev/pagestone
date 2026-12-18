// The jobs of the REST server (#32, docs/reference/rest-api.md#jobs): a render that runs without a
// waiting connection. A job is created from a checked request, waits for a place to render like
// every render (slots.ts) with its request in the store, not in memory (#315), renders within
// jobs.timeoutMs, and keeps its PDF in the store for jobs.ttlMs after it finished. A linked PDF,
// the PDF of the MCP tool render_report kept for its download link only (keep), counts against
// jobs.maxLinkedPerOwner instead of jobs.maxPerOwner and is kept for the link's hour at most. Only
// its owner sees it: to anyone else every job answers as a job that does not exist. What grows with the jobs
// has a limit (jobs.maxQueued, jobs.maxStoredBytes, jobs.maxPerOwner); a new job past one gets 429
// with Retry-After. Its webhook (#36) starts through `onFinished`, its delivery comes back through
// recordWebhook, and `onRemoved` stops it with the job. A job takes its turn in the wait list that
// is fair per caller, as its owner, but counts only against the jobs' limits, not against the wait
// list's (slots.ts).
import { randomBytes } from "node:crypto";
import type { JobSettings } from "../../engine/index.ts";
import type { Sent } from "../body.ts";
import { busy, HttpProblem, problemOfError, type Problem } from "../problem.ts";
import { renderNow, type Rendered, type Renderer } from "../render.ts";
import { retryAfter } from "../render-times.ts";
import { DOWNLOAD_KEY_MS, DownloadKeys } from "./downloads.ts";
import type { JobRecord, JobState, JobStore, JobWebhook, StoredResult } from "./store.ts";

/** Why a job stopped before its end: its owner cancelled it, or the server stops. */
class JobCancelled extends Error {
  constructor() {
    super("The job was cancelled.");
    this.name = "JobCancelled";
  }
}

/** The states of a job that has finished, one way or another. */
const FINISHED: ReadonlySet<JobState> = new Set(["succeeded", "failed", "cancelled"]);

/** How often expired jobs are removed: every minute, or every jobs.ttlMs, but at most every second. */
const SWEEP_MS = 60_000;
const SWEEP_FLOOR_MS = 1000;

/** The answer to a job that does not exist, or is not the caller's: the same, so nothing leaks. */
const notFound = () =>
  new HttpProblem(404, { code: "job-not-found", detail: "There is no such job." });

/** Seconds from `now` until `at`, at least 1, as Retry-After takes them. */
const secondsUntil = (at: number, now: number) => String(Math.max(1, Math.ceil((at - now) / 1000)));

/** What the jobs need: the store, their settings, the renderer, and a clock a test can set. */
export interface JobsOptions {
  readonly store: JobStore;
  readonly settings: JobSettings;
  readonly renderer: Renderer;
  readonly now?: () => number;
  /** Called once a job has finished, with its record: where its log line and webhook start. */
  readonly onFinished?: (record: JobRecord) => void;
  /** Called with the id of a job that was removed or expired: its webhook stops with it. */
  readonly onRemoved?: (id: string) => void;
}

export class Jobs {
  readonly #store: JobStore;
  readonly #settings: JobSettings;
  readonly #renderer: Renderer;
  readonly #now: () => number;
  readonly #onFinished: (record: JobRecord) => void;
  readonly #onRemoved: (id: string) => void;
  /** What stops each job that has not finished, by its id. */
  readonly #running = new Map<string, AbortController>();
  readonly #sweeper: NodeJS.Timeout;
  /** The keys of the links to PDFs the MCP tools return. */
  readonly downloads: DownloadKeys;
  /** Whether close() was called: a request still open then creates no job. */
  #closed = false;
  /** The creation that runs, so the next waits for it. */
  #creating: Promise<unknown> = Promise.resolve();
  /** Each job's run, so a stop can wait for them. */
  readonly #runs = new Set<Promise<void>>();

  constructor(options: JobsOptions) {
    this.#store = options.store;
    this.#settings = options.settings;
    this.#renderer = options.renderer;
    this.#now = options.now ?? Date.now;
    this.#onFinished = options.onFinished ?? (() => undefined);
    this.downloads = new DownloadKeys(this.#now);
    this.#onRemoved = options.onRemoved ?? (() => undefined);
    this.#sweeper = setInterval(
      () => {
        this.sweep().catch(() => undefined);
      },
      Math.max(SWEEP_FLOOR_MS, Math.min(SWEEP_MS, options.settings.ttlMs)),
    );
    this.#sweeper.unref();
  }

  /**
   * Creates a job of `owner` for a checked request and starts it, with the webhook its caller gave;
   * refuses one past a limit.
   */
  create(owner: string, sent: Sent, webhook?: JobWebhook): Promise<JobRecord> {
    // one at a time: the check of the limits and the new job's record must see each other's jobs
    const created = this.#creating.then(() => this.#create(owner, sent, webhook));
    this.#creating = created.catch(() => undefined);
    return created;
  }

  async #create(owner: string, sent: Sent, webhook?: JobWebhook): Promise<JobRecord> {
    if (this.#closed) {
      throw new HttpProblem(503, { code: "stopping", detail: "The server is stopping." });
    }
    await this.sweep();
    const all = await this.#store.all();
    this.#checkLimits(owner, all);
    const record: JobRecord = {
      id: randomBytes(16).toString("base64url"),
      owner,
      state: "queued",
      createdAt: this.#now(),
      ...(webhook === undefined ? {} : { webhook }),
    };
    await this.#store.put(record);
    try {
      await this.#store.putRequest(record.id, sent);
    } catch {
      // a job whose request was not kept was never created, such as on a full disk
      await this.#store.remove(record.id).catch(() => undefined);
      throw new HttpProblem(503, {
        code: "jobs-store-full",
        detail: "The job was not created: its request could not be kept in jobs.dir.",
        hint: "Send the request again later, or ask the operator to check jobs.dir.",
      });
    }
    const controller = new AbortController();
    this.#running.set(record.id, controller);
    // a run records its own failures; a store that fails while recording one leaves nothing to do
    const run = this.#run(record, controller.signal).catch(() => undefined);
    this.#runs.add(run);
    void run.then(() => this.#runs.delete(run));
    return record;
  }

  /** Refuses a new job of `owner` past a limit, with when to try again. */
  #checkLimits(owner: string, all: readonly JobRecord[], linked = false): void {
    const now = this.#now();
    const { maxPerOwner, maxLinkedPerOwner, maxQueued, maxStoredBytes, timeoutMs } = this.#settings;
    // a job that runs or waits frees its room at the latest after its time limit; a finished one
    // when it expires
    const freed = (jobs: readonly JobRecord[]) =>
      Math.min(...jobs.map((job) => job.expiresAt ?? now + timeoutMs));
    // the jobs and the linked PDFs of an owner are counted apart, each against its own setting
    const own = all.filter((job) => job.owner === owner && (job.linked === true) === linked);
    const most = linked ? maxLinkedPerOwner : maxPerOwner;
    if (own.length >= most) {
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
    if (!linked && queued.length >= maxQueued) {
      // a waiting job starts, and frees its place, once a slot comes free
      const { slots, times } = this.#renderer;
      throw busy(
        `${String(maxQueued)} jobs wait already, the most jobs.maxQueued allows.`,
        retryAfter(times.waitMs(0, slots.count, slots.full)),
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

  /**
   * Runs a job to its end: waits for a place, takes its request from the store, renders, keeps the
   * PDF, or records why not.
   */
  async #run(record: JobRecord, signal: AbortSignal): Promise<void> {
    let finished: JobRecord;
    let sent: Sent | undefined;
    try {
      const release = await this.#renderer.slots.take(signal, {
        caller: record.owner,
        bounded: false,
      });
      try {
        sent = await this.#store.takeRequest(record.id);
        if (sent === undefined) throw new Error("The job's request is no longer in the store.");
        await this.#update(record.id, { state: "running", startedAt: this.#now() });
        const rendered = await renderNow(sent, this.#renderer, this.#settings.timeoutMs, signal);
        // a cancel that came as the render ended still wins
        signal.throwIfAborted();
        finished = await this.#keep(record.id, rendered);
      } finally {
        release();
      }
    } catch (error) {
      finished = await this.#finish(
        record.id,
        signal.aborted && signal.reason instanceof JobCancelled
          ? { state: "cancelled" }
          : { state: "failed", problem: problemOfError(error, this.#renderer.branding) },
      );
    } finally {
      this.#running.delete(record.id);
      // a job cancelled while it waited leaves no request behind
      if (sent === undefined) await this.#store.takeRequest(record.id).catch(() => undefined);
    }
    this.#onFinished(finished);
  }

  /**
   * Runs a render outside the job runner, such as the MCP tool render_report, as a job of `owner`
   * that runs while its caller waits: it is refused past a limit before `work` starts, and its PDF
   * is kept as every job's, fetched, counted and removed alike. A render that fails, or whose PDF
   * finds no room, leaves no job; a stop waits for it as for every job.
   */
  async keep(owner: string, work: () => Promise<Rendered>): Promise<JobRecord> {
    const reserved = this.#creating.then(async () => {
      if (this.#closed) {
        throw new HttpProblem(503, { code: "stopping", detail: "The server is stopping." });
      }
      await this.sweep();
      this.#checkLimits(owner, await this.#store.all(), true);
      const now = this.#now();
      const id = randomBytes(16).toString("base64url");
      const record: JobRecord = { id, owner, state: "running", createdAt: now, linked: true };
      await this.#store.put({ ...record, startedAt: now });
      return id;
    });
    this.#creating = reserved.catch(() => undefined);
    const kept = this.#kept(await reserved, work);
    const settled = kept.then(
      () => undefined,
      () => undefined,
    );
    this.#runs.add(settled);
    void settled.then(() => this.#runs.delete(settled));
    return kept;
  }

  /** The reserved job `id` with the PDF of `work`; removed again on any failure. */
  async #kept(id: string, work: () => Promise<Rendered>): Promise<JobRecord> {
    try {
      // kept for its download link only: as long as a link is valid, and never past jobs.ttlMs
      const ttlMs = Math.min(DOWNLOAD_KEY_MS, this.#settings.ttlMs);
      const record = await this.#keep(id, await work(), ttlMs);
      if (record.problem !== undefined)
        throw new HttpProblem(record.problem.status, record.problem);
      return record;
    } catch (error) {
      // the failure is the caller's answer, also when the removal fails as well
      await this.#store.remove(id).catch(() => undefined);
      throw error;
    }
  }

  /**
   * Keeps the PDF of a job that succeeded, with its warnings, unless the stored PDFs would pass
   * their limit.
   */
  async #keep(
    id: string,
    { pdf, warnings }: Rendered,
    ttlMs = this.#settings.ttlMs,
  ): Promise<JobRecord> {
    const all = await this.#store.all();
    const stored = all.reduce((sum, job) => sum + (job.bytes ?? 0), 0);
    if (stored + pdf.byteLength > this.#settings.maxStoredBytes) {
      return this.#finish(id, { state: "failed", problem: storeFull() }, ttlMs);
    }
    await this.#store.putResult(id, pdf);
    const bytes = pdf.byteLength;
    return this.#finish(
      id,
      warnings.length === 0
        ? { state: "succeeded", bytes }
        : { state: "succeeded", bytes, warnings },
      ttlMs,
    );
  }

  /** Marks a job finished with `change`, and when it expires. */
  #finish(
    id: string,
    change: Partial<JobRecord>,
    ttlMs = this.#settings.ttlMs,
  ): Promise<JobRecord> {
    const finishedAt = this.#now();
    return this.#update(id, {
      ...change,
      finishedAt,
      expiresAt: finishedAt + ttlMs,
    });
  }

  async #update(id: string, change: Partial<JobRecord>): Promise<JobRecord> {
    const record = await this.#store.get(id);
    if (record === undefined) throw new JobCancelled();
    const updated = { ...record, ...change };
    await this.#store.put(updated);
    return updated;
  }

  /** Records how the webhook of job `id` went; a job removed meanwhile keeps nothing. */
  async recordWebhook(id: string, webhook: JobWebhook): Promise<void> {
    const record = await this.#store.get(id);
    if (record !== undefined) await this.#store.put({ ...record, webhook });
  }

  /** The job `id` of `owner`, or 404. */
  async get(owner: string, id: string): Promise<JobRecord> {
    const record = await this.#store.get(id);
    if (record === undefined || record.owner !== owner || this.#expired(record)) throw notFound();
    return record;
  }

  /** The PDF of a job that succeeded, or 409 with the job's state. */
  async result(owner: string, id: string): Promise<StoredResult> {
    const record = await this.get(owner, id);
    const stored = record.state === "succeeded" ? await this.#store.result(id) : undefined;
    if (stored !== undefined) return stored;
    const unfinished = !FINISHED.has(record.state);
    throw new HttpProblem(409, {
      code: unfinished ? "job-not-finished" : "job-no-result",
      detail: unfinished
        ? `The job is ${record.state}; its PDF comes once it succeeded.`
        : `The job is ${record.state}; it has no PDF.`,
    });
  }

  /** The PDF a download key opens, or 404 for a key that is not valid, as for a job of another. */
  async download(key: string): Promise<{ id: string; result: StoredResult }> {
    const id = this.downloads.resolve(key);
    const record = id === undefined ? undefined : await this.#store.get(id);
    if (record === undefined) throw notFound();
    return { id: record.id, result: await this.result(record.owner, record.id) };
  }

  /** Cancels a job that waits or runs, or removes a finished one with its PDF; says which. */
  async cancel(owner: string, id: string): Promise<"cancelled" | "removed"> {
    const record = await this.get(owner, id);
    if (FINISHED.has(record.state)) {
      this.downloads.forget(id);
      this.#onRemoved(id);
      await this.#store.remove(id);
      return "removed";
    }
    this.#running.get(id)?.abort(new JobCancelled());
    return "cancelled";
  }

  #expired(record: JobRecord): boolean {
    return record.expiresAt !== undefined && record.expiresAt <= this.#now();
  }

  /** Removes the jobs that expired, with their PDFs. */
  async sweep(): Promise<void> {
    const all = await this.#store.all();
    await Promise.all(
      all
        .filter((job) => this.#expired(job))
        .map((job) => {
          this.downloads.forget(job.id);
          this.#onRemoved(job.id);
          return this.#store.remove(job.id);
        }),
    );
  }

  /** Stops every job, waits until each has ended, and removes all jobs and PDFs. */
  async close(): Promise<void> {
    this.#closed = true;
    clearInterval(this.#sweeper);
    for (const controller of this.#running.values()) controller.abort(new JobCancelled());
    await Promise.allSettled([...this.#runs]);
    await this.#store.close();
  }
}

/** What frees room taken by the caller's jobs: a finished job's PDF counts until it expires. */
const REMOVE_HINT =
  "A finished job frees its room once it is removed or expires, a waiting one once it ends.";

/** Why a finished job has no PDF when the stored PDFs had no room for it. */
function storeFull(): Problem {
  return new HttpProblem(503, {
    code: "jobs-store-full",
    detail: "The PDF was not kept: the stored PDFs take all of jobs.maxStoredBytes.",
    hint: "Send the request again later, or remove finished jobs with DELETE.",
  }).problem;
}
