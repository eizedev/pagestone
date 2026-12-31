// The jobs of the REST server (#32, docs/reference/rest-api.md#jobs): a render that runs without a
// waiting connection. A job is created from a checked request, waits for a place to render like
// every render (slots.ts) with its request in the store, not in memory (#315), renders within
// jobs.timeoutMs, and keeps its PDF in the store for jobs.ttlMs after it finished. A linked PDF,
// the PDF of the MCP tool render_report kept for its download link only (keep), counts against
// jobs.maxLinkedPerOwner instead of jobs.maxPerOwner and is kept for the link's hour at most. Only
// its owner sees it: to anyone else every job answers as a job that does not exist. What grows with
// the jobs has a limit (jobs.maxQueued, jobs.maxStoredBytes, jobs.maxPerOwner); a new job past one
// gets 429 with Retry-After, before its body is read (admission.ts). Its webhook (#36) starts
// through `onFinished`, its delivery comes back through recordWebhook, and `onRemoved` stops it
// with the job. A job takes its turn in the wait list that is fair per caller, as its owner, but
// counts only against the jobs' limits, not against the wait list's (slots.ts).
import { randomBytes } from "node:crypto";
import {
  JobTimeoutError,
  type Branding,
  type JobSettings,
  type Settings,
} from "../../engine/index.ts";
import type { Sent } from "../body.ts";
import { HttpProblem, problemOfError, type Problem } from "../problem.ts";
import { timeoutHint } from "../timeouts.ts";
import {
  JobCancelled,
  notFound,
  pdfNotKept,
  requestNotKept,
  stopping,
  storeFull,
} from "./problems.ts";
import { renderNow, type Rendered, type Renderer } from "../render.ts";
import { DOWNLOAD_KEY_MS, DownloadKeys } from "./downloads.ts";
import { checkReading, Receiving } from "../reading.ts";
import { checkLimits } from "./admission.ts";
import { StoredRoom } from "./room.ts";
import type {
  JobChange,
  JobRecord,
  JobState,
  JobStore,
  JobWebhook,
  StoredRequest,
  StoredResult,
} from "./store.ts";

/** The states of a job that has finished, one way or another. */
const FINISHED: ReadonlySet<JobState> = new Set(["succeeded", "failed", "cancelled"]);

/** How often expired jobs are removed: every minute, or every jobs.ttlMs, but at most every second. */
const SWEEP_MS = 60_000;
const SWEEP_FLOOR_MS = 1000;

/** What the jobs need: the store, their settings, the renderer, and a clock a test can set. */
export interface JobsOptions {
  readonly store: JobStore;
  readonly settings: JobSettings;
  readonly renderer: Renderer;
  readonly now?: () => number;
  /** Called once a job has finished, with its record: where its log line and webhook start. */
  readonly onFinished?: (record: JobRecord) => void;
  /**
   * Called with the id of a job that was removed or expired: its webhook stops with it. Two
   * removals of one job at once (two deletes, or a delete as it expires) can each call it, so it
   * must allow a second call.
   */
  readonly onRemoved?: (id: string) => void;
}

export class Jobs {
  readonly #store: JobStore;
  readonly #room: StoredRoom;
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
  /** The requests of new jobs whose bodies are being read: they count as waiting jobs. */
  readonly #receiving = new Receiving();
  /** The sweep that runs, so the next starts after it and reads the store anew. */
  #sweeping: Promise<unknown> = Promise.resolve();

  constructor(options: JobsOptions) {
    this.#store = options.store;
    this.#room = new StoredRoom(options.settings.maxStoredBytes);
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
   * How many requests of new jobs are being read now.
   * @internal a test seam: the tests wait until a request is counted, rather than for a guessed time.
   */
  get receiving(): number {
    return this.#receiving.total;
  }

  /**
   * Counts a new job of `owner` before its body is read, or refuses it with 429 and Retry-After:
   * past a limit of the jobs, with the bodies being read counted as waiting jobs, or when the
   * server reads as many job bodies as it renders and lets wait (admission.ts). Returns the
   * function to call once the job is created or refused.
   */
  async admit(owner: string): Promise<() => void> {
    if (this.#closed) throw stopping();
    this.#checkLimits(owner, await this.#store.all(), false, this.#receiving);
    checkReading(this.#renderer, this.#receiving, "job requests");
    // counted in the same turn as the check, so two new jobs at once see each other
    return this.#receiving.add(owner);
  }

  /**
   * Creates a job of `owner` for a checked request and starts it, with the webhook its caller gave;
   * refuses one past a limit. A route calls admit first, before it reads the body; the MCP tools
   * read theirs within the MCP endpoint's own bound (mcp/route.ts).
   */
  create(owner: string, sent: Sent, webhook?: JobWebhook): Promise<JobRecord> {
    // one at a time: the check of the limits and the new job's record must see each other's jobs
    const created = this.#creating.then(() => this.#create(owner, sent, webhook));
    this.#creating = created.catch(() => undefined);
    return created;
  }

  async #create(owner: string, sent: Sent, webhook?: JobWebhook): Promise<JobRecord> {
    if (this.#closed) throw stopping();
    await this.sweep();
    const all = await this.#store.all();
    this.#checkLimits(owner, all);
    const record: JobRecord = {
      id: randomBytes(16).toString("base64url"),
      owner,
      state: "queued",
      createdAt: this.#now(),
      ...(sent.report === undefined ? {} : { report: sent.report }),
      ...(webhook === undefined ? {} : { webhook }),
    };
    await this.#store.put(record);
    try {
      await this.#store.putRequest(record.id, sent);
    } catch (error) {
      // a job whose request was not kept was never created, such as on a full disk
      await this.#store.remove(record.id).catch(() => undefined);
      throw requestNotKept(error);
    }
    const controller = new AbortController();
    this.#running.set(record.id, controller);
    // a run records its own failures; a store that fails while recording one leaves nothing to do
    const run = this.#run(record, sent.settings, controller.signal).catch(() => undefined);
    this.#runs.add(run);
    void run.then(() => this.#runs.delete(run));
    return record;
  }

  /** Refuses a new job of `owner` past a limit, with the requests `receiving` counts as waiting. */
  #checkLimits(owner: string, all: readonly JobRecord[], linked = false, receiving?: Receiving) {
    const limits = { settings: this.#settings, renderer: this.#renderer, now: this.#now() };
    const removed = this.#room.removed(all);
    checkLimits(limits, owner, all, { linked, removed, ...(receiving && { receiving }) });
  }

  /**
   * Runs a job to its end: waits for a place, takes its request from the store, renders, keeps the
   * PDF, or records why not. It renders with the `settings` its request was checked with, so a
   * template or report that changes while it waits changes nothing for it.
   */
  async #run(record: JobRecord, settings: Settings, signal: AbortSignal): Promise<void> {
    let finished: JobRecord;
    let sent: StoredRequest | undefined;
    try {
      const release = await this.#renderer.slots.take(signal, {
        caller: record.owner,
        bounded: false,
      });
      try {
        sent = await this.#store.takeRequest(record.id);
        if (sent === undefined) throw new Error("The job's request is no longer in the store.");
        await this.#update(record.id, { state: "running", startedAt: this.#now() });
        const { timeoutMs } = this.#settings;
        const rendered = await renderNow({ ...sent, settings }, this.#renderer, timeoutMs, signal);
        // a cancel that came as the render ended still wins
        signal.throwIfAborted();
        finished = await this.#keep(record.id, rendered);
      } finally {
        release();
      }
    } catch (error) {
      // a job cancelled while it waited leaves no request behind, before it shows its end
      if (sent === undefined) await this.#store.takeRequest(record.id).catch(() => undefined);
      finished = await this.#finish(
        record.id,
        signal.aborted && signal.reason instanceof JobCancelled
          ? { state: "cancelled" }
          : { state: "failed", problem: failure(error, this.#renderer.settings.branding) },
      );
    } finally {
      this.#running.delete(record.id);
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
        throw stopping();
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
        throw new HttpProblem(record.problem, {}, { systemError: record.systemError });
      return record;
    } catch (error) {
      // the failure is the caller's answer, also when the removal fails as well
      await this.#store.remove(id).catch(() => undefined);
      throw error;
    }
  }

  /**
   * Keeps the PDF of a job that succeeded, with its warnings, unless the stored PDFs would pass
   * their limit or jobs.dir takes no file: then the job fails with jobs-store-full.
   */
  async #keep(
    id: string,
    { pdf, warnings }: Rendered,
    ttlMs = this.#settings.ttlMs,
  ): Promise<JobRecord> {
    const bytes = pdf.byteLength;
    const written = await this.#room.take(id, bytes, () => this.#store.all());
    if (written === undefined) {
      return this.#finish(id, { state: "failed", problem: storeFull() }, ttlMs);
    }
    try {
      const failed = await this.#store.putResult(id, pdf).then(
        () => undefined,
        // a folder that takes no more files, such as on a full disk
        (error: unknown) => pdfNotKept(error),
      );
      const kept = { state: "succeeded", bytes, ...(warnings.length > 0 && { warnings }) } as const;
      // awaited, so the room ends only once the record says the bytes
      return await this.#finish(id, failed ?? kept, ttlMs);
    } finally {
      written();
    }
  }

  /** Marks a job finished with `change`, and when it expires. */
  #finish(id: string, change: JobChange, ttlMs = this.#settings.ttlMs): Promise<JobRecord> {
    const finishedAt = this.#now();
    return this.#update(id, {
      ...change,
      finishedAt,
      expiresAt: finishedAt + ttlMs,
    });
  }

  async #update(id: string, change: JobChange): Promise<JobRecord> {
    const updated = await this.#store.update(id, change);
    if (updated === undefined) throw new JobCancelled();
    return updated;
  }

  /** Records how the webhook of job `id` went; a job removed meanwhile keeps nothing. */
  async recordWebhook(id: string, webhook: JobWebhook): Promise<void> {
    await this.#store.update(id, { webhook });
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
    if (stored !== undefined) return this.#room.download(id, stored);
    const unfinished = !FINISHED.has(record.state);
    throw new HttpProblem({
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

  /**
   * Removes the jobs that expired, with their PDFs. One sweep at a time: the timer's and a caller's
   * would otherwise both find an expired job and tell its removal twice. A later sweep reads the
   * store and the clock when its turn comes.
   */
  sweep(): Promise<void> {
    const swept = this.#sweeping.then(() => this.#sweep());
    this.#sweeping = swept.catch(() => undefined);
    return swept;
  }

  async #sweep(): Promise<void> {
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
    await this.#sweeping;
    await this.#store.close();
  }
}

/** The problem of a failed job; one past its time limit names the job's own, jobs.timeoutMs. */
function failure(error: unknown, branding: Branding): Problem {
  const problem = problemOfError(error, branding);
  if (!(error instanceof JobTimeoutError)) return problem;
  return { ...problem, hint: timeoutHint("job", error.limit) };
}
