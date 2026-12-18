// The Chromium PDF engine: one shared browser, a fresh context for each job, and a fresh browser
// after a number of jobs or a crash. Starting a browser costs a few hundred milliseconds, a context
// a few; a browser that lives for ever collects whatever its jobs left behind. A job prints a
// document or draws a Mermaid diagram; both count the same.
import type { Browser } from "playwright-core";
import type { DiagramLimits } from "../../diagram/limits.ts";
import type { MermaidRenderer, RenderMermaidOptions } from "../../diagram/renderer.ts";
import { untilAborted } from "../../job.ts";
import { finished } from "../finished-engine.ts";
import { PdfEngineError, type PdfEngine, type PdfJob } from "../pdf-engine.ts";
import { closeChromium, startChromium, type Launch } from "./launch.ts";
import { drawMermaid } from "./mermaid-page.ts";
import { printPage } from "./print-page.ts";
import { StartFailures } from "./start-failures.ts";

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
}

const DEFAULT_JOBS_PER_BROWSER = 100;

/** One browser and the jobs it took. */
interface Generation {
  browser: Promise<Browser>;
  jobs: number;
  running: number;
  retired: boolean;
}

/** The Chromium engine prints PDFs and draws Mermaid diagrams, in one shared browser. */
export type ChromiumEngine = PdfEngine & MermaidRenderer;

class Engine implements ChromiumEngine {
  readonly #jobsPerBrowser: number;
  readonly #launch: ChromiumEngineOptions["launch"];
  #current: Generation | undefined;
  readonly #all = new Set<Generation>();
  readonly #closing = new Set<Promise<void>>();
  readonly #startFailures: StartFailures;
  #closed = false;

  constructor(options: ChromiumEngineOptions) {
    const jobs = options.jobsPerBrowser ?? DEFAULT_JOBS_PER_BROWSER;
    if (!Number.isInteger(jobs) || jobs < 1) {
      throw new RangeError(
        `jobsPerBrowser must be a whole number of at least 1, not ${String(jobs)}`,
      );
    }
    this.#jobsPerBrowser = jobs;
    this.#launch = options.launch;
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
    { signal }: RenderMermaidOptions = {},
  ): Promise<string> {
    return this.#job((browser) => drawMermaid(browser, source, limits, signal), signal);
  }

  /**
   * Runs one job in the current browser, counted against it, so it is not closed under the job.
   * When `signal` aborts, the job stops waiting for the browser, and the browser stays.
   */
  async #job<T>(work: (browser: Browser) => Promise<T>, signal?: AbortSignal): Promise<T> {
    // a job ended already starts no browser and counts against none
    signal?.throwIfAborted();
    const generation = this.#generation();
    generation.jobs += 1;
    generation.running += 1;
    if (generation.jobs >= this.#jobsPerBrowser) this.#retire(generation);
    try {
      return await work(await untilAborted(generation.browser, signal));
    } catch (error) {
      // a job that was ended from outside fails with its signal's reason, whatever the page said
      if (signal?.aborted) throw signal.reason as Error;
      // a job the engine's close cut off
      if (this.#closed)
        throw new PdfEngineError("closed", "The PDF engine closed.", { cause: error });
      throw error;
    } finally {
      generation.running -= 1;
      if (generation.retired && generation.running === 0) void this.#end(generation);
    }
  }

  async close(): Promise<void> {
    this.#closed = true;
    this.#current = undefined;
    await Promise.all([...this.#all].map((generation) => this.#end(generation)));
    // browsers that were closing already, such as a retired one whose last job just ended
    await Promise.all(this.#closing);
  }

  /** The browser new jobs go to; it starts one if there is none. Two first jobs share one. */
  #generation(): Generation {
    if (this.#closed) throw new PdfEngineError("closed", "The PDF engine is closed.");
    if (this.#current !== undefined) return this.#current;
    // after a failed start, jobs fail with its error for a while instead of starting Chromium
    this.#startFailures.check();
    const generation: Generation = {
      browser: startChromium(this.#launch),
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
 * A PDF engine that prints in Chromium, and draws Mermaid diagrams in the same browser; every PDF
 * passes the check before it is returned.
 */
export function createChromiumEngine(options: ChromiumEngineOptions = {}): ChromiumEngine {
  const engine = new Engine(options);
  return {
    ...finished(engine),
    renderMermaid: (source, limits, mermaidOptions) =>
      engine.renderMermaid(source, limits, mermaidOptions),
  };
}
