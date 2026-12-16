// A render request to a PDF: the one path every interface takes, so the same request gives the
// same PDF from the command line, REST and MCP (PRODUCT.md). The request must have passed
// validateRequest; this resolves the locale, reads the data sets, renders the document from its
// template and prints it in the engine it is given, which checks the finished PDF. All of it runs
// as one job within one time limit (job.ts).
import { readDataSets } from "./data/sets.ts";
import { JOB_LIMITS, runJob } from "./job.ts";
import { resolveLocale } from "./locale/resolve.ts";
import type { PdfEngine } from "./pdf/pdf-engine.ts";
import type { RenderRequest } from "./schema/types.ts";
import { renderDocument } from "./templates/document.ts";

export interface RenderOptions {
  /** The engine that prints, such as createChromiumEngine(). The caller starts and closes it. */
  readonly engine: PdfEngine;
  /**
   * The content of the data sets the request names without content, by name: an upload, or a
   * file the command line was given.
   */
  readonly contents?: ReadonlyMap<string, Uint8Array>;
  /**
   * The most milliseconds the whole render may take, in place of JOB_LIMITS.timeoutMs (60 s). The
   * operator sets it, never a caller: a setting of the server's configuration with #30.
   */
  readonly timeoutMs?: number;
}

/**
 * The PDF of a render request that passed validation. Throws the engine's coded errors, such as a
 * DataError, a TemplateError, a BlockError with a path into the report or a PdfEngineError, and a
 * JobTimeoutError naming the step that was running when the time ran out; describeError
 * (errors.ts) turns each into what a caller is told. The job's template worker and browser context are
 * ended before it rejects; the engine's shared browser stays.
 */
export async function renderPdf(
  request: RenderRequest,
  options: RenderOptions,
): Promise<Uint8Array> {
  const timeoutMs = options.timeoutMs ?? JOB_LIMITS.timeoutMs;
  return runJob(
    async (job) => {
      const date = new Date();
      // the operator's locale settings come with the settings of #30
      const locale = resolveLocale(request.locale);
      const data = await job.step("data", () =>
        readDataSets(request.data, {
          timeZone: locale.timeZone,
          ...(options.contents === undefined ? {} : { contents: options.contents }),
        }),
      );
      const html = await renderDocument(
        request,
        { locale, data: (name) => data.get(name) },
        { job },
      );
      const title = request.report.title;
      return job.step("print", (signal) =>
        options.engine.print(
          html,
          title === undefined ? { date, signal } : { title, date, signal },
        ),
      );
    },
    { timeoutMs },
  );
}
