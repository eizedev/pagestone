// Reading a printed PDF into pdf-lib's objects, with the object limit held while it reads. pdf-lib's
// own PDFDocument.load reads the whole file first, so a small PDF of many tiny objects packed into
// an object stream cost its time and memory before any limit applied. The parser here counts each
// object as pdf-lib stores it: PDFContext.assign is the one step every object passes, whether it
// stands in the file, in an object stream or is read as invalid. finish.ts works on the PDFContext
// alone, since a PDFDocument can only be made from a context through its private constructor.
import { ParseSpeeds, PDFName, PDFNumber, PDFParser, PDFRawStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject, PDFRef } from "@cantoo/pdf-lib";
import { PdfEngineError } from "../pdf-engine.ts";

/** A PdfEngineError "unreadable" with `message`, and what pdf-lib threw as its cause. */
export function unreadable(message: string, cause?: unknown): PdfEngineError {
  return new PdfEngineError("unreadable", message, cause === undefined ? undefined : { cause });
}

/**
 * pdf-lib's parser, reading strictly as PDFDocument.load does with `throwOnInvalidObject`: an
 * object it cannot read fails the read instead of being skipped. It stops at the object after the
 * limit. pdf-lib catches what an object's reading throws and tries the object again as an invalid
 * one, which then fails as well, so `overLimit` tells the limit apart from a malformed PDF. An
 * object stream that declares more objects than the limit leaves room for is refused before pdf-lib
 * decodes it and reads its table of offsets.
 */
class CountingParser extends PDFParser {
  overLimit = false;
  private objects = 0;
  private readonly objectLimit: number;

  constructor(pdf: Uint8Array, objectLimit: number) {
    // yields to the event loop every 100 objects, as PDFDocument.load does by default
    super(pdf, ParseSpeeds.Slow, true);
    this.objectLimit = objectLimit;
  }

  /**
   * Throws so that the read ends: pdf-lib retries a failed object as an invalid one, which throws
   * as well (`throwOnInvalidObject`).
   */
  private refuse(): never {
    this.overLimit = true;
    throw new Error("The object limit is reached.");
  }

  override parseObject(ref?: PDFRef): PDFObject {
    const object = super.parseObject(ref);
    if (
      object instanceof PDFRawStream &&
      object.dict.lookup(PDFName.Type) === PDFName.of("ObjStm")
    ) {
      const declared = object.dict.lookup(PDFName.of("N"));
      // the stream is stored after its objects, so it needs a place of its own
      if (declared instanceof PDFNumber && declared.asNumber() >= this.objectLimit - this.objects) {
        this.refuse();
      }
    }
    return object;
  }

  override async parseDocument(): Promise<PDFContext> {
    const { context } = this;
    const assign = context.assign.bind(context);
    context.assign = (ref, object) => {
      this.objects += 1;
      if (this.objects > this.objectLimit) this.refuse();
      assign(ref, object);
    };
    try {
      return await super.parseDocument();
    } finally {
      // pdf-lib's own method again: objects made later, such as the metadata, are not counted
      Reflect.deleteProperty(context, "assign");
    }
  }
}

/**
 * The objects of `pdf`, read with at most `objectLimit` objects. An object stored again by a later
 * revision counts again, as reading it costs again. Throws "unreadable" for a PDF over the limit,
 * one pdf-lib cannot read and an encrypted one.
 */
export async function readPdf(pdf: Uint8Array, objectLimit: number): Promise<PDFContext> {
  const parser = new CountingParser(pdf, objectLimit);
  let context: PDFContext;
  try {
    context = await parser.parseDocument();
  } catch (error) {
    if (parser.overLimit) {
      throw unreadable(`The finished PDF holds more than ${String(objectLimit)} objects.`);
    }
    throw unreadable("The finished PDF cannot be read: it is malformed or encrypted.", error);
  }
  // an encryption dictionary, also one that names an object the file does not have
  if (context.trailerInfo.Encrypt !== undefined) {
    throw unreadable("The finished PDF is encrypted.");
  }
  return context;
}
