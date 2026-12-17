// The inflated size of a printed PDF's object and cross-reference streams: the check inflates each
// within a limit per stream and a limit for all of them together, before it reads their objects,
// and a PDF over either fails the job with `unreadable`.
import assert from "node:assert/strict";
import { mock, suite, test } from "node:test";
import { PDFObjectStreamParser } from "@cantoo/pdf-lib";
import { PdfEngineError } from "../../../src/engine/index.ts";
import { finishPdf } from "../../../src/engine/pdf/finish/finish.ts";
import { INFLATE_LIMITS } from "../../../src/engine/pdf/finish/inflate.ts";
import { basics, buildPdf, METADATA } from "./fixtures.ts";

/** A PDF whose object stream holds two null objects and inflates to `padding` bytes more. */
const padded = (padding: number, filter?: string) =>
  buildPdf(basics().concat("null", "null"), {
    packed: [4, 5],
    padding,
    ...(filter === undefined ? {} : { filter }),
  });

/** For assert.rejects: an `unreadable` error whose message matches `message`. */
const unreadable = (message: RegExp) => (error: unknown) =>
  error instanceof PdfEngineError && error.code === "unreadable" && message.test(error.message);

suite("object and cross-reference streams", () => {
  test("a stream within the limits is read", async () => {
    await finishPdf(padded(10_000), METADATA, { streamBytes: 20_000, totalStreamBytes: 20_100 });
  });

  test("a stream that inflates past the limit per stream is refused", async () => {
    await assert.rejects(
      finishPdf(padded(10_000), METADATA, { streamBytes: 5_000 }),
      unreadable(/stream larger than .* once inflated/),
    );
  });

  test("streams that inflate past the limit for all of them together are refused", async () => {
    // the object stream fits both limits; the cross-reference stream after it is over the total
    await assert.rejects(
      finishPdf(padded(10_000), METADATA, { streamBytes: 20_000, totalStreamBytes: 10_050 }),
      unreadable(/streams larger than .* together once inflated/),
    );
  });

  test("a stream far past the default limit is refused before its objects are read", async () => {
    const unpack = mock.method(PDFObjectStreamParser, "forStream");
    try {
      await assert.rejects(
        finishPdf(padded(INFLATE_LIMITS.streamBytes + 1), METADATA),
        unreadable(/stream larger than 32 MiB once inflated/),
      );
      assert.equal(unpack.mock.callCount(), 0);
    } finally {
      unpack.mock.restore();
    }
  });

  test("a stream with a filter other than FlateDecode is refused", async () => {
    for (const filter of ["/LZWDecode", "[/ASCIIHexDecode /FlateDecode]"]) {
      await assert.rejects(
        finishPdf(padded(0, filter), METADATA),
        unreadable(/filter other than FlateDecode/),
        filter,
      );
    }
  });
});
