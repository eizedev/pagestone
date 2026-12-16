// The last step of every job: the PDF an engine printed is read, gets its metadata, is written
// anew and checked. The check reads the objects that were just written, so what it passed is what
// the caller gets: no second copy of an object, no older revision and no object stream it did not
// see. finished-engine.ts runs it for every engine.
import { PDFDocument, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import { PdfEngineError } from "../pdf-engine.ts";
import { checkPdf } from "./check.ts";
import { setMetadata, type PdfMetadata } from "./metadata.ts";
import { nameOf } from "./objects.ts";

/**
 * The largest PDF the check reads, in bytes. pdf-lib holds the whole PDF in memory several times,
 * so the limit keeps one job from taking the service's memory; a report with many pictures stays
 * well below it.
 */
const PDF_SIZE_LIMIT = 256 * 1024 * 1024;

/**
 * pdf-lib reads strictly: an object it cannot read fails the job instead of being skipped. It
 * changes no metadata on its own, and keeps an XFA form so that the check sees and refuses it.
 */
const LOAD_OPTIONS = Object.freeze({
  throwOnInvalidObject: true,
  updateMetadata: false,
  preserveXFA: true,
});

/**
 * Written whole, never as an update appended to the old bytes, and without object streams, so
 * every dictionary stays readable in the file. No page or form appearance is added.
 */
const SAVE_OPTIONS = Object.freeze({
  rewrite: true,
  useObjectStreams: false,
  addDefaultPage: false,
  updateFieldAppearances: false,
});

function unreadable(message: string, cause?: unknown): PdfEngineError {
  return new PdfEngineError("unreadable", message, cause === undefined ? undefined : { cause });
}

/**
 * Deletes the object and cross-reference streams of the file read. pdf-lib keeps them as objects
 * besides the objects they hold, and would write them out with their old, packed content.
 */
function dropFileStreams(context: PDFContext): void {
  for (const [ref, value] of context.enumerateIndirectObjects()) {
    const type = value instanceof PDFStream ? nameOf(context, value.dict, "Type") : undefined;
    if (type === "ObjStm" || type === "XRef") context.delete(ref);
  }
}

async function load(pdf: Uint8Array): Promise<PDFDocument> {
  let document: PDFDocument;
  try {
    document = await PDFDocument.load(pdf, LOAD_OPTIONS);
  } catch (error) {
    throw unreadable("The finished PDF cannot be read: it is malformed or encrypted.", error);
  }
  // pdf-lib refuses an encrypted PDF only when its encryption dictionary exists
  if (document.context.trailerInfo.Encrypt !== undefined) {
    throw unreadable("The finished PDF is encrypted.");
  }
  return document;
}

/**
 * Sets the metadata of a printed PDF, writes it anew and checks it. Throws a PdfEngineError
 * "unreadable" for a PDF it cannot read and "refused" for one that fails the check.
 */
export async function finishPdf(
  pdf: Uint8Array,
  metadata: PdfMetadata,
  sizeLimit = PDF_SIZE_LIMIT,
): Promise<Uint8Array> {
  if (pdf.byteLength > sizeLimit) {
    throw unreadable(
      `The finished PDF is larger than ${String(Math.floor(sizeLimit / 1024 / 1024))} MiB.`,
    );
  }
  const document = await load(pdf);
  dropFileStreams(document.context);
  setMetadata(document, metadata);
  let finished: Uint8Array;
  try {
    finished = await document.save(SAVE_OPTIONS);
  } catch (error) {
    throw unreadable("The finished PDF cannot be written anew.", error);
  }
  checkPdf(document.context);
  return finished;
}
