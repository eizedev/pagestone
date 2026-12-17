// The object and cross-reference streams of a printed PDF, inflated before their objects are read
// (read.ts), within a limit per stream and a limit for all of them together. The check reads every
// object of the PDF, also those packed into these streams, so their inflated size is what the
// reading costs; the PDF's own size limit says nothing about it.
import { inflateSync } from "node:zlib";
import { PDFArray, PDFName, PDFRawStream } from "@cantoo/pdf-lib";

/**
 * The limits of inflating. A report's objects take about 180 bytes each in a measurement of a
 * Chromium PDF full of links, so 100,000 objects, the object limit, take about 17 MiB. A stream
 * may hold twice that, and all of them together four times.
 */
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

/** Why a stream was not inflated: over a limit, or a filter the check does not inflate. */
export class InflateRefusal extends Error {}

const FLATE = PDFName.of("FlateDecode");

/** Whether the stream is compressed with FlateDecode, uncompressed, or with anything else. */
function filterOf(stream: PDFRawStream): "flate" | "none" | "other" {
  const filter = stream.dict.lookup(PDFName.of("Filter"));
  if (filter === undefined) return "none";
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
   * bytes counted here. Throws an InflateRefusal for a stream over a limit, inflated up to the
   * limit and no further, and for a filter other than FlateDecode.
   */
  inflate(stream: PDFRawStream): PDFRawStream {
    const filter = filterOf(stream);
    if (filter === "other") {
      throw new InflateRefusal(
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
        bytes = new Uint8Array(room + 1);
      }
    }
    if (bytes.byteLength > room) throw this.overLimit(room);
    this.total += bytes.byteLength;
    const dict = stream.dict.clone();
    dict.delete(PDFName.of("Filter"));
    dict.delete(PDFName.of("DecodeParms"));
    return PDFRawStream.of(dict, bytes);
  }

  /** The refusal of a stream that inflates past `room`: the limit per stream, or the total's rest. */
  private overLimit(room: number): InflateRefusal {
    const mib = (limit: number) => `${String(Math.floor(limit / 1024 / 1024))} MiB`;
    const { streamBytes, totalBytes } = this.limits;
    return new InflateRefusal(
      room === streamBytes
        ? `an object or cross-reference stream larger than ${mib(streamBytes)} once inflated`
        : `object and cross-reference streams larger than ${mib(totalBytes)} together once inflated`,
    );
  }
}
