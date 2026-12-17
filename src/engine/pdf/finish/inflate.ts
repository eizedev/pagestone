// The object and cross-reference streams of a printed PDF, inflated before their objects are read
// (read.ts), within a limit per stream and a limit for all of them together. A cross-reference
// stream must also hold the entries it declares, and no more than the object limit. The check reads
// every object of the PDF, also those packed into these streams, so their inflated size is what the
// reading costs; the PDF's own size limit says nothing about it.
import { inflateSync } from "node:zlib";
import { PDFArray, PDFName, PDFNumber, PDFRawStream } from "@cantoo/pdf-lib";

/** The limits of inflating; docs/concepts/printing.md gives their reasons. */
export interface InflateLimits {
  /** The most bytes one stream inflates to. */
  readonly streamBytes: number;
  /** The most bytes all streams of the PDF inflate to together. */
  readonly totalBytes: number;
}

export const INFLATE_LIMITS: InflateLimits = Object.freeze({
  streamBytes: 32 * 1024 * 1024,
  totalBytes: 64 * 1024 * 1024,
});

/** Why a stream was refused: over a limit, in a filter the check does not inflate, or short. */
export class StreamRefusal extends Error {}

const FLATE = PDFName.of("FlateDecode");

/** Whether the stream is compressed with FlateDecode, uncompressed, or with anything else. */
function filterOf(stream: PDFRawStream): "flate" | "none" | "other" {
  const filter = stream.dict.lookup(PDFName.of("Filter"));
  if (filter === undefined || (filter instanceof PDFArray && filter.size() === 0)) return "none";
  if (filter === FLATE) return "flate";
  if (filter instanceof PDFArray && filter.size() === 1 && filter.lookup(0) === FLATE) {
    return "flate";
  }
  return "other";
}

/** Counts the inflated bytes of a PDF's object and cross-reference streams against the limits. */
export class StreamInflater {
  private total = 0;
  private readonly limits: InflateLimits;

  constructor(limits: InflateLimits) {
    this.limits = limits;
  }

  /**
   * The stream with its content inflated and its filter removed, so its objects are read from the
   * bytes counted here. Throws an StreamRefusal for a stream over a limit, inflated up to the
   * limit and no further, and for a filter other than FlateDecode.
   */
  inflate(stream: PDFRawStream): PDFRawStream {
    const filter = filterOf(stream);
    if (filter === "other") {
      throw new StreamRefusal(
        "an object or cross-reference stream with a filter other than FlateDecode",
      );
    }
    const room = Math.min(this.limits.streamBytes, this.limits.totalBytes - this.total);
    let bytes: Uint8Array;
    if (filter === "none") bytes = stream.contents;
    else {
      try {
        bytes = inflateSync(stream.contents, { maxOutputLength: Math.max(room, 1) });
      } catch (error) {
        if ((error as { code?: string }).code !== "ERR_BUFFER_TOO_LARGE") throw error;
        throw this.overLimit(room);
      }
    }
    if (bytes.byteLength > room) throw this.overLimit(room);
    this.total += bytes.byteLength;
    const dict = stream.dict.clone();
    dict.delete(PDFName.of("Filter"));
    dict.delete(PDFName.of("DecodeParms"));
    return PDFRawStream.of(dict, bytes);
  }

  /** The refusal of a stream that inflates past `room`: the limit per stream, or what is left. */
  private overLimit(room: number): StreamRefusal {
    const mib = (limit: number) => `${String(Math.floor(limit / 1024 / 1024))} MiB`;
    const { streamBytes, totalBytes } = this.limits;
    return new StreamRefusal(
      room === streamBytes
        ? `an object or cross-reference stream larger than ${mib(streamBytes)} once inflated`
        : `object and cross-reference streams larger than ${mib(totalBytes)} together once inflated`,
    );
  }
}

/** The whole number `value` is, if it is one of at least 0, else undefined. */
const count = (value: unknown): number | undefined =>
  value instanceof PDFNumber && Number.isSafeInteger(value.asNumber()) && value.asNumber() >= 0
    ? value.asNumber()
    : undefined;

/**
 * Throws a StreamRefusal for an inflated cross-reference stream that declares entries its content
 * does not hold, or more entries than `objectLimit` and the free first one: the entries are read
 * one by one, so their number is what reading them costs, not the stream's size.
 */
export function checkXrefEntries(stream: PDFRawStream, objectLimit: number): void {
  const { dict } = stream;
  const widths = dict.lookup(PDFName.of("W"));
  const index = dict.lookup(PDFName.of("Index"));
  const lengths =
    index instanceof PDFArray
      ? index
          .asArray()
          .filter((_, at) => at % 2 === 1)
          .map((entry) => count(dict.context.lookup(entry)))
      : [count(dict.lookup(PDFName.of("Size")))];
  const width =
    widths instanceof PDFArray
      ? widths.asArray().reduce<number | undefined>((sum, entry) => {
          const one = count(dict.context.lookup(entry));
          return sum === undefined || one === undefined ? undefined : sum + one;
        }, 0)
      : undefined;
  const entries = lengths.reduce<number | undefined>(
    (sum, one) => (sum === undefined || one === undefined ? undefined : sum + one),
    0,
  );
  if (entries === undefined || width === undefined) {
    throw new StreamRefusal("a cross-reference stream without whole numbers for its entries");
  }
  if (entries > objectLimit + 1) {
    throw new StreamRefusal(
      `a cross-reference stream of more than ${String(objectLimit + 1)} entries`,
    );
  }
  if (entries > 0 && (width === 0 || entries * width > stream.contents.byteLength)) {
    throw new StreamRefusal("a cross-reference stream that declares more entries than it holds");
  }
}
