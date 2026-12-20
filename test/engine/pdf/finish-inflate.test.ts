// The inflated size of a printed PDF's object and cross-reference streams: the check inflates each
// within a limit per stream and a limit for all of them together, before it reads their objects,
// and a PDF over either fails the job with `pdf-unreadable`.
import assert from "node:assert/strict";
import { mock, suite, test } from "node:test";
import { PDFObjectStreamParser, PDFRef } from "@cantoo/pdf-lib";
import { PdfEngineError } from "../../../src/engine/index.ts";
import { finishPdf } from "../../../src/engine/pdf/finish/finish.ts";
import { INFLATE_LIMITS } from "../../../src/engine/pdf/finish/inflate.ts";
import { readPdf } from "../../../src/engine/pdf/finish/read.ts";
import { basics, buildPdf, METADATA } from "./fixtures.ts";

/** A PDF whose object stream holds two null objects and inflates to `padding` bytes more. */
const padded = (padding: number, filter?: string) =>
  buildPdf(basics().concat("null", "null"), {
    packed: [4, 5],
    padding,
    ...(filter === undefined ? {} : { filter }),
  });

/** For assert.rejects: an `pdf-unreadable` error whose message matches `message`. */
const unreadable = (message: RegExp) => (error: unknown) =>
  error instanceof PdfEngineError && error.code === "pdf-unreadable" && message.test(error.message);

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

  test("a stream exactly at the limit per stream is read, also with its filter in an array", async () => {
    const pdf = padded(10_000, "[/FlateDecode]");
    // the stream's inflated size: its offsets, its two objects and the padding
    const size = 10_000 + "4 0 5 5 ".length + "null\nnull\n".length;
    await finishPdf(pdf, METADATA, { streamBytes: size });
    await assert.rejects(
      finishPdf(pdf, METADATA, { streamBytes: size - 1 }),
      unreadable(/stream larger than/),
    );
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

/** A PDF of a catalogue and a page tree, then `streams` as objects 3 and on, each `[dict, content]`. */
function streamsPdf(...streams: [string, string][]): Uint8Array {
  let file = "%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
  file += "2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n";
  let at = 0;
  streams.forEach(([dict, content], index) => {
    at = file.length;
    file += `${String(index + 3)} 0 obj\n<< ${dict} /Length ${String(content.length)} >>\n`;
    file += `stream\n${content}\nendstream\nendobj\n`;
  });
  file += `startxref\n${String(at)}\n%%EOF\n`;
  return Buffer.from(file, "latin1");
}

/** A PDF found through one cross-reference stream with `dict` and `content`. */
const xrefPdf = (dict: string, content = "") =>
  streamsPdf([`/Type /XRef /Root 1 0 R ${dict}`, content]);

suite("a cross-reference stream", () => {
  test("that declares more entries than it holds is refused", async () => {
    for (const dict of ["/Size 1000 /W [1 1 1]", "/Size 4 /Index [0 2 5 100] /W [1 2 1]"]) {
      await assert.rejects(
        finishPdf(xrefPdf(dict, "x".repeat(12)), METADATA),
        unreadable(/declares more entries than it holds/),
        dict,
      );
    }
  });

  test("of entries without width, or without whole numbers, is refused", async () => {
    await assert.rejects(
      finishPdf(xrefPdf("/Size 3 /W [0 0 0]"), METADATA),
      unreadable(/declares more entries than it holds/),
    );
    await assert.rejects(
      finishPdf(xrefPdf("/Size 3 /W [1 -1 1]", "x".repeat(9)), METADATA),
      unreadable(/without whole numbers/),
    );
  });

  test("of more entries than the object limit and the free first one is refused, however short", async () => {
    const overLimit = unreadable(/more entries than the object limit allows/);
    await assert.rejects(finishPdf(xrefPdf("/Size 10000000 /W [1 1 1]"), METADATA), overLimit);
    const limits = { objectLimit: 51 };
    await finishPdf(xrefPdf("/Size 52 /W [1 0 0]", "x".repeat(52)), METADATA, limits);
    await assert.rejects(
      finishPdf(xrefPdf("/Size 53 /W [1 0 0]", "x".repeat(53)), METADATA, limits),
      overLimit,
    );
  });

  test("streams that together declare more entries than the object limit are refused", async () => {
    // each within the limit, together over it with a free first entry each
    const stream: [string, string] = [
      "/Type /XRef /Root 1 0 R /Size 30 /W [1 0 0]",
      "x".repeat(30),
    ];
    await finishPdf(streamsPdf(stream), METADATA, { objectLimit: 51 });
    await assert.rejects(
      finishPdf(streamsPdf(stream, stream), METADATA, { objectLimit: 51 }),
      unreadable(/more entries than the object limit allows/),
    );
  });
});

suite("an object stream", () => {
  /** A PDF whose object stream, object 3, holds `table` and then `objects`, uncompressed. */
  const objectStreamPdf = (count: number, table: string, objects: string) =>
    streamsPdf(
      [`/Type /ObjStm /N ${String(count)} /First ${String(table.length)}`, table + objects],
      ["/Type /XRef /Root 1 0 R /Size 6 /W [1 0 0]", "x".repeat(6)],
    );

  test("whose objects are read, each from its own part, in any order of offsets", async () => {
    const objects = "[1 2 0 R]\n(text)";
    for (const table of ["7 0 8 10 ", "8 10\0\r\n7 0 extra words "]) {
      const pdf = objectStreamPdf(2, table, objects);
      const context = await readPdf(pdf, { ...INFLATE_LIMITS, objects: 100 });
      assert.equal(context.lookup(PDFRef.of(7, 0))?.toString(), "[ 1 2 0 R ]", table);
      assert.equal(context.lookup(PDFRef.of(8, 0))?.toString(), "(text)", table);
    }
    await finishPdf(objectStreamPdf(0, "", ""), METADATA);
  });

  test("whose table does not match its content is refused", async () => {
    const cases: Record<string, [number, string, string]> = {
      "an offset again": [2, "4 0 5 0 ", "[0 0 0 0]"],
      "a comment in the table": [1, "4 % one\n0 ", "null"],
      "an offset past the content": [1, "4 9 ", "null"],
      "fewer objects than declared": [3, "4 0 5 5 ", "null\n[1 2]"],
      "a word for a number": [1, "4 x ", "null"],
    };
    for (const [name, [count, table, objects]] of Object.entries(cases)) {
      await assert.rejects(
        finishPdf(objectStreamPdf(count, table, objects), METADATA),
        unreadable(/table of objects does not match its content/),
        name,
      );
    }
  });

  test("with an object that runs into the next object's part cannot be read", async () => {
    // the array of object 4 ends after the offset of object 5
    await assert.rejects(
      finishPdf(objectStreamPdf(2, "4 0 5 1 ", "[[0]]"), METADATA),
      unreadable(/malformed or encrypted/),
    );
  });
});
