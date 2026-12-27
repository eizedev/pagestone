// The Chromium PDF engine: one shared browser, a fresh context for each job, and a fresh browser
// after a number of jobs or a crash. Starting a browser costs a few hundred milliseconds, a context
// a few; a browser that lives for ever collects whatever its jobs left behind. A job prints a
// document or draws a Mermaid diagram; both count the same. A start past its limit fails, and a
// job's work that goes on past the grace time after its signal retires its browser; the engine says
// it is stuck until that work ends.
import type { Browser } from "playwright-core";
import type { DiagramLimits } from "../../diagram/limits.ts";
import type { MermaidRenderer, RenderMermaidOptions } from "../../diagram/renderer.ts";
import { checkTimeout, endsWithin, GRACE_MS, untilAborted } from "../../job.ts";
import { finished } from "../finished-engine.ts";
import { PdfEngineError, type PdfEngine, type PdfJob } from "../pdf-engine.ts";
import { closeChromium, layersOf, startChromium, type Launch } from "./launch.ts";
import { drawMermaid } from "./mermaid-page.ts";
import { printPage } from "./print-page.ts";
import { sandboxWarning, type SandboxLevel } from "./sandbox-level.ts";
import type { SandboxLayers } from "./sandbox-layers.ts";
import { StartFailures } from "./start-failures.ts";
import { BROWSER_START_TIMEOUT_MS } from "./start-limit.ts";

export interface ChromiumEngineOptions {
  /**
   * How many jobs one browser prints before a fresh one takes over; the old one closes when its
   * last job ends. Default 100.
   */
  jobsPerBrowser?: number;
  /**
   * Starts Chromium with the engine's options. Tests use it to watch the browser; the engine checks
   * whatever it returns, so it cannot switch the sandbox off. Not meant for other callers.
   * @internal
   */
  launch?: Launch;
  /** The clock of the waits after a failed start, in milliseconds. Tests pass their own. @internal */
  now?: () => number;
  /**
   * The most milliseconds a browser may take to start and pass its check; a start that takes
   * longer fails with `browser-launch`, and the next job starts a fresh browser. Default
   * BROWSER_START_TIMEOUT_MS, the setting limits.browserStartMs.
   */
  startTimeoutMs?: number;
  /**
   * The layers of its sandbox a browser must have, checked at each start; a browser with fewer
   * fails to start with `browser-sandbox`. Default `full`, the setting browser.sandbox (sandbox-level.ts).
   */
  sandbox?: SandboxLevel;
  /**
   * Called with the warning (sandboxWarning) at a browser start whose layers the level cannot vouch
   * for, once for each different warning: for the CLI, which has no ready line to put it on.
   */
  onSandboxWarning?: (warning: string) => void;
  /** How long a job's work may go on after its signal, GRACE_MS. Tests pass less. @internal */
  graceMs?: number;
  /** How long close() waits for its browsers, CLOSE_WAIT_MS. Tests pass less. @internal */
  closeWaitMs?: number;
}

const DEFAULT_JOBS_PER_BROWSER = 100;

/**
 * How long close() waits for its browsers, in milliseconds. A browser closes within a second;
 * on a host busy with other work it has taken over 10 s, and the wait leaves room for that.
 */
const CLOSE_WAIT_MS = 30_000;

/** `ms`, or a RangeError when a Node.js timer cannot keep it. */
function checkedMs(name: string, ms: number): number {
  checkTimeout(name, ms);
  return ms;
}

/** Resolves after `ms`, without keeping the process alive. */
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms).unref());

/** One browser and the jobs it took. */
interface Generation {
  browser: Promise<Browser>;
  jobs: number;
  running: number;
  retired: boolean;
}

/** The Chromium engine prints PDFs and draws Mermaid diagrams, in one shared browser. */
export type ChromiumEngine = PdfEngine &
  MermaidRenderer & {
    /**
     * Whether a browser start or a job ran past its time and has not ended. The engine takes jobs
     * then, in a fresh browser, but what ran past its time may hold the process: the server's
     * /readyz answers 503 until it ends.
     */
    stuck(): boolean;
    /**
     * The layers of the sandbox the browser runs with, read and checked at its start
     * (launch.ts). It starts the browser if none runs.
     */
    sandboxLayers(): Promise<SandboxLayers>;
  };

class Engine implements ChromiumEngine {
  readonly #jobsPerBrowser: number;
  readonly #launch: ChromiumEngineOptions["launch"];
  #current: Generation | undefined;
  readonly #all = new Set<Generation>();
  readonly #closing = new Set<Promise<void>>();
  readonly #startFailures: StartFailures;
  readonly #startTimeoutMs: number;
  readonly #sandbox: SandboxLevel;
  readonly #onSandboxWarning: ((warning: string) => void) | undefined;
  readonly #warned = new Set<string>();
  readonly #graceMs: number;
  readonly #closeWaitMs: number;
  /** The starts and jobs that ran past their time and have not ended. */
  #overdue = 0;
  #closed = false;

  constructor(options: ChromiumEngineOptions) {
    const jobs = options.jobsPerBrowser ?? DEFAULT_JOBS_PER_BROWSER;
    if (!Number.isInteger(jobs) || jobs < 1) {
      throw new RangeError(
        `jobsPerBrowser must be a whole number of at least 1, not ${String(jobs)}`,
      );
    }
    this.#jobsPerBrowser = jobs;
    this.#startTimeoutMs = checkedMs(
      "startTimeoutMs",
      options.startTimeoutMs ?? BROWSER_START_TIMEOUT_MS,
    );
    this.#graceMs = checkedMs("graceMs", options.graceMs ?? GRACE_MS);
    this.#closeWaitMs = checkedMs("closeWaitMs", options.closeWaitMs ?? CLOSE_WAIT_MS);
    this.#launch = options.launch;
    this.#sandbox = options.sandbox ?? "full";
    this.#onSandboxWarning = options.onSandboxWarning;
    this.#startFailures = new StartFailures(options.now);
  }

  async start(): Promise<void> {
    await this.#generation().browser;
  }

  async print(html: string, { signal, maxPages }: PdfJob = {}): Promise<Uint8Array> {
    return this.#job((browser) => printPage(browser, html, { signal, maxPages }), signal);
  }

  async renderMermaid(
    source: string,
    limits: DiagramLimits,
    { signal, theme, warn }: RenderMermaidOptions = {},
  ): Promise<string> {
    return this.#job(
      (browser) => drawMermaid(browser, source, limits, { signal, theme, warn }),
      signal,
    );
  }

  stuck(): boolean {
    return this.#overdue > 0;
  }

  async sandboxLayers(): Promise<SandboxLayers> {
    return layersOf(await this.#generation().browser);
  }

  /**
   * Runs one job in the current browser, counted against it, so it is not closed under the job.
   * When `signal` aborts, the job ends with its reason once its work stopped, or after the grace
   * time: work still running then counts as stuck, and its browser takes no new job and closes
   * when its other jobs have ended.
   */
  async #job<T>(work: (browser: Browser) => Promise<T>, signal?: AbortSignal): Promise<T> {
    // a job ended already starts no browser and counts against none
    signal?.throwIfAborted();
    const generation = this.#generation();
    generation.jobs += 1;
    generation.running += 1;
    if (generation.jobs >= this.#jobsPerBrowser) this.#retire(generation);
    try {
      const running = untilAborted(generation.browser, signal).then(work);
      // work still running after the grace time holds its browser: no new job goes there, and it
      // closes once the jobs it still has ended, this one now (finally below)
      return await endsWithin(running, signal, this.#graceMs, () => {
        this.#overdueUntil(running);
        this.#retire(generation);
      });
    } catch (error) {
      // a job that was ended from outside fails with its signal's reason, whatever the page said
      if (signal?.aborted) throw signal.reason as Error;
      // a job the engine's close cut off
      if (this.#closed)
        throw new PdfEngineError("print-closed", "The PDF engine closed.", { cause: error });
      throw error;
    } finally {
      generation.running -= 1;
      // one that close() or a crash ended already has left #all
      if (generation.retired && generation.running === 0 && this.#all.has(generation)) {
        void this.#end(generation);
      }
    }
  }

  /** Closes every browser; one that does not close within CLOSE_WAIT_MS is left behind. */
  async close(): Promise<void> {
    this.#closed = true;
    this.#current = undefined;
    const ending = Promise.all([...this.#all].map((generation) => this.#end(generation)))
      // browsers that were closing already, such as a retired one whose last job just ended
      .then(() => Promise.all(this.#closing));
    await Promise.race([ending, delay(this.#closeWaitMs)]);
  }

  /** Counts the engine as stuck until `work` settles. Its rejection is its caller's. */
  #overdueUntil(work: Promise<unknown>): void {
    this.#overdue += 1;
    const settled = () => {
      this.#overdue -= 1;
    };
    work.then(settled, settled);
  }

  /**
   * Hands a started browser's warning to onSandboxWarning, once for each different warning: a fresh
   * browser with other layers is heard of too. A callback that throws, such as a write to a closed
   * pipe, does not touch the browser.
   */
  #warn(browser: Browser): void {
    const warning = sandboxWarning(layersOf(browser), this.#sandbox);
    if (warning === undefined || this.#warned.has(warning)) return;
    this.#warned.add(warning);
    try {
      this.#onSandboxWarning?.(warning);
    } catch {
      // the warning is lost, the print goes on
    }
  }

  /** The browser new jobs go to; it starts one if there is none. Two first jobs share one. */
  #generation(): Generation {
    if (this.#closed) throw new PdfEngineError("print-closed", "The PDF engine is closed.");
    if (this.#current !== undefined) return this.#current;
    // after a failed start, jobs fail with its error for a while instead of starting Chromium
    this.#startFailures.check();
    const starting = startChromium(this.#launch, this.#startTimeoutMs, this.#sandbox);
    const generation: Generation = {
      browser: withinTime(starting, this.#startTimeoutMs, () => {
        this.#overdueUntil(starting);
      }),
      jobs: 0,
      running: 0,
      retired: false,
    };
    this.#current = generation;
    this.#all.add(generation);
    generation.browser.then(
      // a crashed browser takes no new jobs; the next job starts a fresh one. It ends like a
      // closed one, so close() waits until its folder is removed too; one the engine is closing
      // already has left #all
      (browser) => {
        this.#startFailures.started();
        browser.on("disconnected", () => {
          if (this.#all.has(generation)) void this.#end(generation);
        });
        this.#warn(browser);
      },
      // a browser that did not start is tried again by a later job (start-failures.ts)
      (error: unknown) => {
        this.#startFailures.failed(error);
        this.#forget(generation);
      },
    );
    return generation;
  }

  /** New jobs go to a fresh browser; this one closes when its last job ends. */
  #retire(generation: Generation): void {
    generation.retired = true;
    if (this.#current === generation) this.#current = undefined;
  }

  #forget(generation: Generation): void {
    this.#retire(generation);
    this.#all.delete(generation);
  }

  async #end(generation: Generation): Promise<void> {
    this.#forget(generation);
    const closing = generation.browser
      .then((browser) => closeChromium(browser))
      // a browser that did not start or is gone already needs no closing
      .catch(() => undefined);
    this.#closing.add(closing);
    await closing;
    this.#closing.delete(closing);
  }
}

/**
 * `starting`, or a `browser-launch` error once `ms` passed; `late` runs then. A browser that starts later
 * closes at once.
 */
function withinTime(starting: Promise<Browser>, ms: number, late: () => void): Promise<Browser> {
  let timer: NodeJS.Timeout | undefined;
  const tooLate = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      late();
      starting.then((browser) => closeChromium(browser)).catch(() => undefined);
      reject(
        new PdfEngineError(
          "browser-launch",
          `Chromium did not start and pass its check within ${String(ms)} ms.`,
        ),
      );
    }, ms);
  });
  return Promise.race([starting, tooLate]).finally(() => {
    clearTimeout(timer);
  });
}

/**
 * A PDF engine that prints in Chromium, and draws Mermaid diagrams in the same browser; every PDF
 * passes the check before it is returned.
 */
export function createChromiumEngine(options: ChromiumEngineOptions = {}): ChromiumEngine {
  const engine = new Engine(options);
  return {
    ...finished(engine),
    renderMermaid: (source, limits, mermaidOptions) =>
      engine.renderMermaid(source, limits, mermaidOptions),
    stuck: () => engine.stuck(),
    sandboxLayers: () => engine.sandboxLayers(),
  };
}
