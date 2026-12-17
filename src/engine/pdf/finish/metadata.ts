// The metadata of a finished PDF, set by Pagestone on purpose: a title, the producer and the job's
// date. Whatever Chromium wrote goes, its name and version, the machine's time zone and any XMP
// packet, so a PDF names no browser, path, user or host. Decision 0002 lets an operator rename the
// producer.
import { PDFDict, PDFHexString, PDFName, PDFRef, PDFStream, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import { dictionaries, nameOf, resolve } from "./objects.ts";

/** What the finished PDF says about itself. */
export interface PdfMetadata {
  /** The title. Undefined keeps the title Chromium took from the document's `<title>`. */
  title: string | undefined;
  producer: string;
  /** The creation and modification date, written in UTC. */
  date: Date;
}

/** The title Chromium wrote from the document's `<title>`, as text. */
function documentTitle(context: PDFContext): string | undefined {
  const info = resolve(context, context.trailerInfo.Info);
  if (!(info instanceof PDFDict)) return undefined;
  const title = resolve(context, info.get(PDFName.Title));
  return title instanceof PDFString || title instanceof PDFHexString
    ? title.decodeText()
    : undefined;
}

/** Removes every XMP packet: the /Metadata entries and the streams they named. */
function removeXmp(context: PDFContext): void {
  for (const [ref, value] of context.enumerateIndirectObjects()) {
    if (value instanceof PDFStream && nameOf(context, value.dict, "Type") === "Metadata") {
      context.delete(ref);
    }
  }
  for (const { dict } of dictionaries(context)) {
    const metadata = dict.get(PDFName.of("Metadata"));
    if (metadata instanceof PDFRef) context.delete(metadata);
    dict.delete(PDFName.of("Metadata"));
  }
}

/**
 * Replaces the document information dictionary with one that holds only the title, the producer
 * and the dates, and removes every XMP packet. The old dictionary is deleted, not only unlinked:
 * the writer writes every object it holds. The new one is written as pdf-lib's PDFDocument writes
 * it: text as hex strings in UTF-16, the dates as PDF date strings.
 */
export function setMetadata(context: PDFContext, metadata: PdfMetadata): void {
  const title = metadata.title ?? documentTitle(context);
  const old = context.trailerInfo.Info;
  if (old instanceof PDFRef) context.delete(old);
  delete context.trailerInfo.Info;
  // the file identifier: a viewer does not need it, and a producer may derive it from the old metadata
  delete context.trailerInfo.ID;
  removeXmp(context);
  const info = context.obj({});
  if (title) info.set(PDFName.Title, PDFHexString.fromText(title));
  info.set(PDFName.Producer, PDFHexString.fromText(metadata.producer));
  info.set(PDFName.CreationDate, PDFString.fromDate(metadata.date));
  info.set(PDFName.ModDate, PDFString.fromDate(metadata.date));
  context.trailerInfo.Info = context.register(info);
}
