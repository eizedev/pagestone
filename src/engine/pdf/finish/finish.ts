// The last step of every job: the PDF an engine printed is read, gets its metadata, is written
// anew and checked. Its limits hold at the earliest point pdf-lib leaves: the size before the PDF
// is read, the objects and the inflated size of their streams while it is read (read.ts), and
// their nesting after it is read and before it is written anew. The check reads the objects that
// were just written: no older revision and no object stream it did not see, and one copy of each
// object, since it refuses a later generation.
// finished-engine.ts runs it for every engine.
import { PDFCatalog, PDFPageLeaf, PDFPageTree, PDFStream, PDFWriter } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import { ReportTooLargeError } from "../../budget.ts";
import { PDF_SIZE_LIMIT, pdfTooLarge } from "../pdf-size.ts";
import { checkPdf } from "./check.ts";
import { setMetadata, type PdfMetadata } from "./metadata.ts";
import { INFLATE_LIMITS } from "./inflate.ts";
import { nameOf, nestedDeeperThan } from "./objects.ts";
import { readPdf, unreadable } from "./read.ts";

/**
 * The most indirect objects the check reads. Chromium writes one per link, so a report whose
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
 * How many objects pdf-lib's writer writes before it yields to the event loop, its default. It
 * writes the whole file, never an update appended to the old bytes, and without object streams,
 * so every dictionary stays readable in the file.
 */
const OBJECTS_PER_TICK = 50;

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

export interface FinishLimits {
  /** The largest PDF in bytes the check reads. Default PDF_SIZE_LIMIT. */
  readonly sizeLimit?: number;
  /** The most indirect objects read. Default OBJECT_LIMIT. */
  readonly objectLimit?: number;
  /** The most bytes one object or cross-reference stream inflates to. Default INFLATE_LIMITS. */
  readonly streamBytes?: number;
  /** The most bytes all of them inflate to together. Default INFLATE_LIMITS. */
  readonly totalStreamBytes?: number;
  /** The deepest nesting inside one object. Default DEPTH_LIMIT. */
  readonly depthLimit?: number;
  /** The most pages the PDF may have, the print budget's `pages`. Default: no limit. */
  readonly maxPages?: number | undefined;
}

/**
 * Refuses a PDF with nesting deeper than `depthLimit`, before it costs the time and memory of being
 * written anew.
 */
function checkDepth(context: PDFContext, depthLimit: number): void {
  const deep = nestedDeeperThan(context, depthLimit);
  if (deep === false) return;
  const where = deep === undefined ? "in its trailer" : `in object ${String(deep)}`;
  throw unreadable(
    `The finished PDF nests more than ${String(depthLimit)} levels deep (${where}).`,
  );
}

/**
 * Sets the metadata of a printed PDF, writes it anew and checks it. Throws a PdfEngineError
 * "pdf-unreadable" for a PDF it cannot read or that is over a limit, and "pdf-refused" for one that fails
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
    streamBytes = INFLATE_LIMITS.streamBytes,
    totalStreamBytes = INFLATE_LIMITS.totalBytes,
    maxPages,
  } = limits;
  if (pdf.byteLength > sizeLimit) throw pdfTooLarge(sizeLimit);
  const context = await readPdf(pdf, {
    objects: objectLimit,
    streamBytes,
    totalBytes: totalStreamBytes,
  });
  checkDepth(context, depthLimit);
  dropFileStreams(context);
  setMetadata(context, metadata);
  let finished: Uint8Array;
  try {
    finished = await PDFWriter.forContext(context, OBJECTS_PER_TICK).serializeToBuffer();
  } catch (error) {
    throw unreadable("The finished PDF cannot be written anew.", error);
  }
  checkPdf(context);
  if (maxPages !== undefined) checkPages(context, maxPages);
  return finished;
}

/**
 * Throws a ReportTooLargeError when the PDF has more pages than `maxPages`, at the first page past
 * it. It walks the page tree only of a PDF that passed the check, with an explicit stack instead of
 * pdf-lib's recursive `traverse`, and counts each kid before it reads it: a walk that meets more
 * kids than the PDF has objects, or a tree pdf-lib cannot read, makes the PDF unreadable.
 */
function checkPages(context: PDFContext, maxPages: number): void {
  const objects = context.enumerateIndirectObjects().length;
  let visited = 0;
  let pages = 0;
  try {
    const catalog = context.lookup(context.trailerInfo.Root);
    if (!(catalog instanceof PDFCatalog)) throw new TypeError("The root is no catalogue.");
    const pending: PDFPageTree[] = [catalog.Pages()];
    for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
      const kids = node.Kids();
      for (let index = 0; index < kids.size(); index += 1) {
        visited += 1;
        // kids are indirect objects, so a tree has no more kids than the PDF has objects
        if (visited > objects) throw new RangeError("The page tree has more kids than objects.");
        const kid = kids.lookup(index);
        if (kid instanceof PDFPageTree) pending.push(kid);
        else if (kid instanceof PDFPageLeaf) {
          pages += 1;
          if (pages > maxPages) throw new ReportTooLargeError("pages", maxPages, pages);
        }
      }
    }
  } catch (error) {
    if (error instanceof ReportTooLargeError) throw error;
    throw unreadable("The pages of the finished PDF cannot be counted.", error);
  }
}
