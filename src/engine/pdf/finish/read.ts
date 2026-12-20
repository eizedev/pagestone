// Reading a printed PDF into pdf-lib's objects, with the object limit held while it reads. pdf-lib's
// own PDFDocument.load reads the whole file first, so a small PDF of many tiny objects packed into
// an object stream cost its time and memory before any limit applied. The parser here counts each
// object as pdf-lib stores it: PDFContext.assign is the one step every object passes, whether it
// stands in the file, in an object stream or is read as invalid. finish.ts works on the PDFContext
// alone, since a PDFDocument can only be made from a context through its private constructor.
import { ParseSpeeds, PDFName, PDFNumber, PDFParser, PDFRawStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject, PDFRef } from "@cantoo/pdf-lib";
import { PdfEngineError } from "../pdf-engine.ts";
import { StreamInflater, StreamRefusal, type InflateLimits } from "./inflate.ts";
import { unpackObjects, xrefEntries } from "./streams.ts";

/** A PdfEngineError "pdf-unreadable" with `message`, and what pdf-lib threw as its cause. */
export function unreadable(message: string, cause?: unknown): PdfEngineError {
  return new PdfEngineError("pdf-unreadable", message, cause === undefined ? undefined : { cause });
}

/**
 * pdf-lib's parser, reading strictly as PDFDocument.load does with `throwOnInvalidObject`: an
 * object it cannot read fails the read instead of being skipped. It stops at the object after the
 * limit. pdf-lib catches what an object's reading throws and tries the object again as an invalid
 * one, which then fails as well, so `overLimit` tells the limit apart from a malformed PDF. An
 * object stream that declares more objects than the limit leaves room for is refused before it is
 * inflated. Every object and cross-reference stream is inflated within its limits (inflate.ts),
 * and checked against what it declares before it is read (streams.ts): the objects of an object
 * stream are read and stored here, and all cross-reference streams together may declare as many
 * entries as the object limit, besides a free first entry each. `refusal` says why a stream was
 * refused.
 */
class CountingParser extends PDFParser {
  overLimit = false;
  refusal: StreamRefusal | undefined;
  private objects = 0;
  private xrefStreams = 0;
  private xrefEntries = 0;
  private readonly objectLimit: number;
  private readonly inflater: StreamInflater;

  constructor(pdf: Uint8Array, limits: ReadLimits) {
    // yields to the event loop every 100 objects, as PDFDocument.load does by default
    super(pdf, ParseSpeeds.Slow, true);
    this.objectLimit = limits.objects;
    this.inflater = new StreamInflater(limits);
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
    if (!(object instanceof PDFRawStream)) return object;
    const type = object.dict.lookup(PDFName.Type);
    if (type === PDFName.of("ObjStm")) {
      const declared = object.dict.lookup(PDFName.of("N"));
      // the stream is stored after its objects, so it needs a place of its own
      if (declared instanceof PDFNumber && declared.asNumber() >= this.objectLimit - this.objects) {
        this.refuse();
      }
    }
    if (type !== PDFName.of("ObjStm") && type !== PDFName.of("XRef")) return object;
    try {
      const inflated = this.inflater.inflate(object);
      if (type === PDFName.of("ObjStm")) {
        return unpackObjects(inflated, (objectRef, packed) => {
          this.context.assign(objectRef, packed);
        });
      }
      this.xrefStreams += 1;
      this.xrefEntries += xrefEntries(
        inflated,
        this.objectLimit + this.xrefStreams - this.xrefEntries,
      );
      return inflated;
    } catch (error) {
      if (error instanceof StreamRefusal) this.refusal = error;
      throw error;
    }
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

/** The limits of reading: the most objects, and the inflated size of the streams that hold them. */
export interface ReadLimits extends InflateLimits {
  readonly objects: number;
}

/**
 * The objects of `pdf`, read within `limits`. An object stored again by a later revision counts
 * again, as reading it costs again. Throws "pdf-unreadable" for a PDF over a limit, one pdf-lib cannot
 * read and an encrypted one.
 */
export async function readPdf(pdf: Uint8Array, limits: ReadLimits): Promise<PDFContext> {
  const parser = new CountingParser(pdf, limits);
  let context: PDFContext;
  try {
    context = await parser.parseDocument();
  } catch (error) {
    if (parser.overLimit) {
      throw unreadable(`The finished PDF holds more than ${String(limits.objects)} objects.`);
    }
    if (parser.refusal !== undefined) {
      throw unreadable(`The finished PDF holds ${parser.refusal.message}.`);
    }
    throw unreadable("The finished PDF cannot be read: it is malformed or encrypted.", error);
  }
  // an encryption dictionary, also one that names an object the file does not have
  if (context.trailerInfo.Encrypt !== undefined) {
    throw unreadable("The finished PDF is encrypted.");
  }
  return context;
}
