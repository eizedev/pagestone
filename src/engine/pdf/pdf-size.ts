// The largest PDF Pagestone takes from an engine, in one place: the Chromium engine stops reading
// its PDF at this size, and the check of every finished PDF (finish/) refuses a larger one from
// any engine.
import { PdfEngineError } from "./pdf-engine.ts";

/**
 * The largest PDF in bytes. pdf-lib holds the whole PDF in memory several times, so the limit
 * keeps one job from taking the service's memory; a report with many pictures stays well below it.
 */
export const PDF_SIZE_LIMIT = 256 * 1024 * 1024;

/** The job's error for a PDF over `limit` bytes. */
export function pdfTooLarge(limit: number): PdfEngineError {
  return new PdfEngineError(
    "pdf-unreadable",
    `The finished PDF is larger than ${String(Math.floor(limit / 1024 / 1024))} MiB.`,
  );
}
