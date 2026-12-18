// A render request to a PDF: the one path every interface takes, so the same request gives the
// same PDF from the command line, REST and MCP (PRODUCT.md). The request must have passed
// validateRequest; this resolves the locale, reads the data sets, renders the document from its
// template and prints it in the engine it is given, which checks the finished PDF. All of it runs
// as one job within one time limit (job.ts). The report's print budget (budget.ts) holds over all
// of it: the blocks count against it before the engine is touched, and the engine prints no more
// than its pages.
import { checkBlockLimits, type BlockLimits } from "./blocks/limits.ts";
import { DEFAULT_BRANDING, type Branding } from "./branding.ts";
import { printBudget, type PrintBudget } from "./budget.ts";
import { readDataSets } from "./data/sets.ts";
import type { MermaidRenderer } from "./diagram/renderer.ts";
import { JOB_LIMITS, runJob, type Job } from "./job.ts";
import { resolveLocale } from "./locale/resolve.ts";
import type { PdfEngine } from "./pdf/pdf-engine.ts";
import type { Picture, RenderRequest } from "./schema/types.ts";
import { checkDocument, renderDocument } from "./templates/document.ts";

export interface RenderOptions {
  /** The engine that prints, such as createChromiumEngine(). The caller starts and closes it. */
  readonly engine: PdfEngine;
  /**
   * What draws the report's diagram blocks: the Chromium engine is one, so a caller passes the
   * engine here too. A report with a diagram block needs one.
   */
  readonly mermaid?: MermaidRenderer;
  /**
   * The content of the data sets the request names without content, by name: an upload, or a
   * file the command line was given.
   */
  readonly contents?: ReadonlyMap<string, Uint8Array>;
  /**
   * The most milliseconds the whole render may take, in place of JOB_LIMITS.timeoutMs (60 s). The
   * operator sets it, never a caller: the server's setting limits.jobTimeoutMs.
   */
  readonly timeoutMs?: number;
  /**
   * Limits of the print budget in place of PRINT_BUDGET. The operator sets them, never a caller:
   * the server's settings limits.budget.*.
   */
  readonly budget?: Partial<PrintBudget>;
  /** Limits of each block in place of BLOCK_LIMITS, set by the operator as the budget is. */
  readonly blockLimits?: Partial<BlockLimits>;
  /**
   * The operator's branding, from resolveBranding, in place of DEFAULT_BRANDING. The PDF names
   * its pdfProducer in its metadata. Its `logo` setting is a path, which the engine does not read:
   * the interface reads the file and gives it as `logo`.
   */
  readonly branding?: Branding;
  /**
   * The operator's logo, from brandingLogo (logo.ts): a cover that sends no logo of its own
   * shows it.
   */
  readonly logo?: Picture;
  /**
   * Stops the render when it aborts, as its time limit does, and the render rejects with the
   * signal's reason: a REST job its caller cancels (#32).
   */
  readonly signal?: AbortSignal;
}

/** What a check of a request takes: a render's options, without what prints. */
export type CheckOptions = Omit<RenderOptions, "engine" | "mermaid" | "branding">;

/** The block context of a request: its locale, its data sets read within the job, its limits. */
async function contextOf(request: RenderRequest, options: CheckOptions, job: Job) {
  // the operator's locale settings are not a server setting yet (#237)
  const locale = resolveLocale(request.locale);
  const data = await job.step("data", () =>
    readDataSets(request.data, {
      timeZone: locale.timeZone,
      ...(options.contents === undefined ? {} : { contents: options.contents }),
    }),
  );
  return {
    locale,
    data: (name: string) => data.get(name),
    limits: checkBlockLimits(options.blockLimits),
    ...(options.logo === undefined ? {} : { logo: options.logo }),
  };
}

/**
 * The PDF of a render request that passed validation. Throws the engine's coded errors, such as a
 * DataError, a TemplateError, a BlockError or a TextLimitError with a path into the report, a
 * ReportTooLargeError or a PdfEngineError, and a JobTimeoutError naming the step that was running
 * when the time ran out; describeError (errors.ts) turns each into what a caller is told. The job's template worker and
 * browser context are ended before it rejects; the engine's shared browser stays. Throws a
 * RangeError, before it reads any data, for a budget limit that is no whole number of at least 0,
 * a block limit that is no whole number of at least 1, or a setting that is neither.
 */
export async function renderPdf(
  request: RenderRequest,
  options: RenderOptions,
): Promise<Uint8Array> {
  const timeoutMs = options.timeoutMs ?? JOB_LIMITS.timeoutMs;
  const budget = printBudget(options.budget);
  // a wrong limit fails before any data is read
  checkBlockLimits(options.blockLimits);
  return runJob(
    async (job) => {
      const date = new Date();
      const context = await contextOf(request, options, job);
      const html = await renderDocument(request, context, {
        job,
        budget,
        mermaid: options.mermaid,
      });
      const title = request.report.title;
      return job.step("print", (signal) => {
        const producer = (options.branding ?? DEFAULT_BRANDING).pdfProducer;
        const print = { date, signal, maxPages: budget.pages, producer };
        return options.engine.print(html, title === undefined ? print : { ...print, title });
      });
    },
    { timeoutMs, signal: options.signal },
  );
}

/**
 * Checks a request that passed validation as renderPdf would render it, and prints nothing: it
 * reads the data sets and renders the blocks, charts included, within the same time limit
 * (checkDocument says what it leaves to the render). Throws what renderPdf throws for those steps.
 */
export async function checkRender(request: RenderRequest, options: CheckOptions): Promise<void> {
  const budget = printBudget(options.budget);
  // a wrong limit fails before any data is read
  checkBlockLimits(options.blockLimits);
  await runJob(
    async (job) => {
      const context = await contextOf(request, options, job);
      await checkDocument(request, context, { job, budget });
    },
    { timeoutMs: options.timeoutMs ?? JOB_LIMITS.timeoutMs, signal: options.signal },
  );
}
