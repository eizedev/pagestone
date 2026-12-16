// A render request to a PDF: the one path every interface takes, so the same request gives the
// same PDF from the command line, REST and MCP (PRODUCT.md). The request must have passed
// validateRequest; this resolves the locale, reads the data sets, renders the document from its
// template and prints it in the engine it is given, which checks the finished PDF.
import { readDataSets } from "./data/sets.ts";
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
}

/**
 * The PDF of a render request that passed validation. Throws the engine's coded errors, such as a
 * DataError, a TemplateError, a BlockError with a path into the report or a PdfEngineError; describeError
 * (errors.ts) turns each into what a caller is told.
 */
export async function renderPdf(
  request: RenderRequest,
  options: RenderOptions,
): Promise<Uint8Array> {
  const date = new Date();
  // the request's locale settings come with #87, the operator's with the settings of #30
  const locale = resolveLocale();
  const data = readDataSets(request.data, {
    timeZone: locale.timeZone,
    ...(options.contents === undefined ? {} : { contents: options.contents }),
  });
  const html = await renderDocument(request, { locale, data: (name) => data.get(name) });
  const title = request.report.title;
  return options.engine.print(html, title === undefined ? { date } : { title, date });
}
