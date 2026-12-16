// The last step of every job: the PDF an engine printed is read, gets its metadata, is written
// anew and checked. Its limits hold at the earliest point pdf-lib leaves: the size before the PDF
// is read, the objects and their nesting after it is read and before it is written anew. The check
// reads the objects that were just written: no older revision and no object stream it did not see,
// and one copy of each object, since it refuses a later generation.
// finished-engine.ts runs it for every engine.
import { PDFDocument, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import { ReportTooLargeError } from "../../budget.ts";
import { PdfEngineError } from "../pdf-engine.ts";
import { PDF_SIZE_LIMIT, pdfTooLarge } from "../pdf-size.ts";
import { checkPdf } from "./check.ts";
import { setMetadata, type PdfMetadata } from "./metadata.ts";
import { nameOf, nestedDeeperThan } from "./objects.ts";

/**
 * The most indirect objects the PDF may hold. Chromium writes one per link, so a report whose
 * 20,000 printed cells are all links holds about 20,000. Writing anew and checking 100,000 took
 * about 10 seconds and 225 MiB in a measurement on a laptop; 200,000 took 33 seconds and 711 MiB.
 */
const OBJECT_LIMIT = 100_000;

/**
 * The most arrays and dictionaries inside each other in one object, the object itself counted.
 * Chromium's reports nest 3 deep; pdf-lib reads nesting with recursion, and its writer writes it so.
 */
const DEPTH_LIMIT = 32;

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

export interface FinishLimits {
  /** The largest PDF in bytes the check reads. Default PDF_SIZE_LIMIT. */
  readonly sizeLimit?: number;
  /** The most indirect objects. Default OBJECT_LIMIT. */
  readonly objectLimit?: number;
  /** The deepest nesting inside one object. Default DEPTH_LIMIT. */
  readonly depthLimit?: number;
  /** The most pages the PDF may have, the print budget's `pages`. Default: no limit. */
  readonly maxPages?: number | undefined;
}

/**
 * Refuses a PDF with more objects than `objectLimit` or nesting deeper than `depthLimit`, before
 * it costs the time and memory of being written anew.
 */
function checkShape(context: PDFContext, objectLimit: number, depthLimit: number): void {
  if (context.enumerateIndirectObjects().length > objectLimit) {
    throw unreadable(`The finished PDF holds more than ${String(objectLimit)} objects.`);
  }
  const deep = nestedDeeperThan(context, depthLimit);
  if (deep === false) return;
  const where = deep === undefined ? "in its trailer" : `in object ${String(deep)}`;
  throw unreadable(
    `The finished PDF nests more than ${String(depthLimit)} levels deep (${where}).`,
  );
}

/**
 * Sets the metadata of a printed PDF, writes it anew and checks it. Throws a PdfEngineError
 * "unreadable" for a PDF it cannot read or that is over a limit, and "refused" for one that fails
 * the check, and a ReportTooLargeError for one with more pages than `maxPages`.
 */
export async function finishPdf(
  pdf: Uint8Array,
  metadata: PdfMetadata,
  limits: FinishLimits = {},
): Promise<Uint8Array> {
  const {
    sizeLimit = PDF_SIZE_LIMIT,
    objectLimit = OBJECT_LIMIT,
    depthLimit = DEPTH_LIMIT,
    maxPages,
  } = limits;
  if (pdf.byteLength > sizeLimit) throw pdfTooLarge(sizeLimit);
  const document = await load(pdf);
  checkShape(document.context, objectLimit, depthLimit);
  dropFileStreams(document.context);
  setMetadata(document, metadata);
  let finished: Uint8Array;
  try {
    finished = await document.save(SAVE_OPTIONS);
  } catch (error) {
    throw unreadable("The finished PDF cannot be written anew.", error);
  }
  checkPdf(document.context);
  if (maxPages !== undefined) checkPages(document, maxPages);
  return finished;
}

/**
 * Throws a ReportTooLargeError when the PDF has more pages than `maxPages`. It walks the page tree
 * only of a PDF that passed the check; a tree pdf-lib cannot walk makes the PDF unreadable.
 */
function checkPages(document: PDFDocument, maxPages: number): void {
  let pages: number;
  try {
    pages = document.getPageCount();
  } catch (error) {
    throw unreadable("The pages of the finished PDF cannot be counted.", error);
  }
  if (pages > maxPages) throw new ReportTooLargeError("pages", maxPages, pages);
}
