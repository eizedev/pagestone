// One time limit around a whole render. Each step has its own limits (the template worker's, a
// diagram's), but a job of many slow steps could still run far too long. A job has one deadline and
// one AbortSignal that every step gets: when the deadline passes, the signal aborts, and each step
// stops what it started (a template worker, a browser context with its page) before it rejects.
// The shared browser stays. The job then fails with a JobTimeoutError that names the step that was
// running. A step that has not stopped GRACE_MS after the abort is no longer waited for. The code that renders passes the limit, from the operator's
// settings (settings/settings.ts).

/** The limit of one job. */
export interface JobLimits {
  /**
   * The most milliseconds a whole render may take, from reading the data to the checked PDF. Above
   * the limits of each step, so it ends what they leave: many steps that are each slow but within
   * their limit. Measured on a laptop: a table of 100,000 rows of two columns, five times the rows a
   * table prints by default (blocks/limits.ts), renders and prints in about 6 s.
   */
  readonly timeoutMs: number;
}

export const JOB_LIMITS: JobLimits = Object.freeze({ timeoutMs: 60_000 });

/**
 * How long a step may take to stop what it started after its signal aborted, in milliseconds. A
 * template worker or a browser page ends within milliseconds; what is not done by then is left
 * behind, and the Chromium engine counts it as stuck.
 */
export const GRACE_MS = 10_000;

/** The steps of a render, in their order. */
export type JobStep =
  /** Waiting for a free place to render, on a server busy with other renders. */
  | "queue"
  /** Reading the data sets. */
  | "data"
  /** Drawing the report's diagrams, each in a page of its own. */
  | "diagrams"
  /** Rendering the report's blocks to HTML. */
  | "blocks"
  /** Rendering the document from its template, in a worker. */
  | "template"
  /** Printing the document in the PDF engine, with the check of the finished PDF. */
  | "print";

const DOING: Record<JobStep, string> = {
  queue: "waiting for its turn",
  data: "reading the data",
  diagrams: "drawing the diagrams",
  blocks: "rendering the blocks",
  template: "rendering the template",
  print: "printing the PDF",
};

/**
 * The states of a job of the REST server, as its status says them over REST and MCP: waiting,
 * rendering, and the three ends.
 */
export const JOB_STATES = Object.freeze([
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
] as const);
export type JobState = (typeof JOB_STATES)[number];

/** Every step, in the order a job runs them. */
export const JOB_STEPS = Object.keys(DOING) as readonly JobStep[];

/**
 * A job that went past its time limit. The message names the step and the limit, and holds no
 * value from the request, so it can go into an answer and a log.
 */
export class JobTimeoutError extends Error {
  readonly code = "job-timeout";
  /** The step that was running when the time ran out. */
  readonly step: JobStep;
  /** The limit, in milliseconds. */
  readonly limit: number;

  constructor(step: JobStep, limit: number) {
    super(`The render took longer than its limit of ${String(limit)} ms, while ${DOING[step]}.`);
    this.name = "JobTimeoutError";
    this.step = step;
    this.limit = limit;
  }
}

/** The longest timer Node.js keeps: 2^31 - 1 milliseconds. A longer one fires at once. */
export const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/** Throws a RangeError when `ms` is no time limit a Node.js timer can keep. */
export function checkTimeout(name: string, ms: number): void {
  if (!(Number.isSafeInteger(ms) && ms > 0 && ms <= MAX_TIMEOUT_MS)) {
    throw new RangeError(`${name} must be a whole number from 1 to ${String(MAX_TIMEOUT_MS)}`);
  }
}

/** What a render's steps get from their job. */
export interface Job {
  /** Aborts when the job's time runs out; its reason is the JobTimeoutError. */
  readonly signal: AbortSignal;
  /**
   * Runs one step of the job. The step gets the job's signal and must stop all it started when it
   * aborts, then reject. Throws the JobTimeoutError when the time ran out during the step, also
   * when the step returned or failed in another way after that: no step's error hides the timeout.
   * A step that has not ended GRACE_MS after the signal aborted is no longer waited for.
   */
  step<T>(name: JobStep, work: (signal: AbortSignal) => T | Promise<T>): Promise<T>;
}

/** How a job is run: its limit, and a signal of the caller that stops it before the limit. */
export interface JobOptions extends Partial<JobLimits> {
  /**
   * Stops the job when it aborts, as the deadline does: each step ends what it started, and the
   * job rejects with the signal's reason. A REST job that its caller cancels gives one (#32).
   */
  readonly signal?: AbortSignal | undefined;
  /** GRACE_MS in its place. Tests pass less. @internal */
  readonly graceMs?: number;
}

/**
 * The result of `work`, run as one job within the limit. A step that does not give the event loop
 * back, such as reading the data, cannot be stopped while it runs: the deadline is checked again
 * when it returns. Throws a RangeError when the limit is out of range.
 */
export async function runJob<T>(
  work: (job: Job) => Promise<T>,
  options: JobOptions = {},
): Promise<T> {
  const { timeoutMs } = { ...JOB_LIMITS, ...options };
  checkTimeout("timeoutMs", timeoutMs);
  options.signal?.throwIfAborted();
  const controller = new AbortController();
  const { signal } = controller;
  const stop = () => {
    if (!signal.aborted) controller.abort(options.signal?.reason);
  };
  options.signal?.addEventListener("abort", stop, { once: true });
  const deadline = performance.now() + timeoutMs;
  let current: JobStep = "data";
  const expire = () => {
    if (!signal.aborted) controller.abort(new JobTimeoutError(current, timeoutMs));
  };
  const timer = setTimeout(expire, timeoutMs);
  // the reason, once the time is up: the timer may not have run yet after a step that held the thread
  const timedOut = (): Error | undefined => {
    if (performance.now() >= deadline) expire();
    return signal.aborted ? (signal.reason as Error) : undefined;
  };
  const job: Job = {
    signal,
    async step(name, run) {
      let reason = timedOut();
      if (reason !== undefined) throw reason;
      current = name;
      try {
        // the job ends after the grace time, also when the step does not end on its signal
        const result = await endsWithin(Promise.resolve(run(signal)), signal, options.graceMs);
        reason = timedOut();
        if (reason !== undefined) throw reason;
        return result;
      } catch (error) {
        throw timedOut() ?? error;
      }
    },
  };
  try {
    return await work(job);
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", stop);
  }
}

/** A job without a time limit, for a step that runs on its own, outside of runJob. */
export function untimedJob(): Job {
  const { signal } = new AbortController();
  return { signal, step: async (_name, run) => run(signal) };
}

/**
 * `promise`, or a rejection with the signal's reason as soon as it aborts. For waiting on something
 * shared that the job must not stop, such as the browser starting: the wait ends, the thing goes on.
 */
export async function untilAborted<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T> {
  if (signal === undefined) return promise;
  signal.throwIfAborted();
  let onAbort: () => void = () => undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => {
      reject(signal.reason as Error);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([promise, aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

/**
 * `promise`, or, once `signal` aborted and `promise` has not settled within `graceMs`, a rejection
 * with the signal's reason; `late` runs then. For work that should stop on the signal and is given
 * the time to, but not more.
 */
export async function endsWithin<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
  graceMs = GRACE_MS,
  late: () => void = () => undefined,
): Promise<T> {
  if (signal === undefined) return promise;
  let timer: NodeJS.Timeout | undefined;
  let onAbort: () => void = () => undefined;
  const gaveUp = new Promise<never>((_, reject) => {
    onAbort = () => {
      timer = setTimeout(() => {
        late();
        reject(signal.reason as Error);
      }, graceMs);
    };
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([promise, gaveUp]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}
