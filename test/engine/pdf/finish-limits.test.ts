// What the check of every finished PDF cannot read, and its limits: the size, the objects while
// pdf-lib reads them, the nesting, and the pages with the walk of the page tree.
import assert from "node:assert/strict";
import { mock, suite, test } from "node:test";
import { PDFContext, PDFObjectStreamParser } from "@cantoo/pdf-lib";
import { ReportTooLargeError } from "../../../src/engine/index.ts";
import { finishPdf } from "../../../src/engine/pdf/finish/finish.ts";
import { basics, buildPdf, failsWith, METADATA } from "./fixtures.ts";

suite("a PDF the check cannot read", () => {
  const pdf = buildPdf(basics());
  const cases: Record<string, Uint8Array> = {
    empty: new Uint8Array(),
    "not a PDF": Buffer.from("hello, world"),
    "cut off": pdf.subarray(0, pdf.length / 2),
    "without a catalogue": buildPdf([]),
    "with a page tree for a catalogue": buildPdf(["<< /Type /Pages /Kids [] /Count 0 >>"]),
    "with an object that cannot be read": buildPdf(basics().concat("<< /A ) >>")),
    encrypted: buildPdf(
      basics().concat("<< /Filter /Standard /V 1 /R 2 /O <00> /U <00> /P -1 >>"),
      {
        trailer: "/Encrypt 4 0 R /ID [<00> <00>]",
      },
    ),
    "encrypted with a missing dictionary": buildPdf(basics(), { trailer: "/Encrypt 9 0 R" }),
  };
  for (const [name, bytes] of Object.entries(cases)) {
    test(name, async () => {
      await assert.rejects(finishPdf(bytes, METADATA), failsWith("unreadable"));
    });
  }
});

suite("a PDF over a limit", () => {
  test("the size", async () => {
    const pdf = buildPdf(basics());
    await assert.rejects(
      finishPdf(pdf, METADATA, { sizeLimit: pdf.length - 1 }),
      failsWith("unreadable"),
    );
    await finishPdf(pdf, METADATA, { sizeLimit: pdf.length });
  });

  /** A PDF whose fourth object is `depth` arrays inside each other, the innermost holding `inner`. */
  const nested = (depth: number, inner = "") =>
    buildPdf(basics().concat("[".repeat(depth) + inner + "]".repeat(depth)));

  test("nesting deeper than its limit, also far deeper than pdf-lib reads", async () => {
    await finishPdf(nested(32), METADATA);
    await finishPdf(nested(32, "1"), METADATA);
    for (const pdf of [nested(33), nested(33, "/A"), nested(100_000)]) {
      await assert.rejects(finishPdf(pdf, METADATA), failsWith("unreadable"));
    }
    await assert.rejects(
      finishPdf(nested(32), METADATA, { depthLimit: 31 }),
      failsWith("unreadable"),
    );
  });
});

suite("a PDF over the page limit, or with a page tree that is no tree", () => {
  /** A PDF whose page tree holds `count` pages, side by side. */
  const flat = (count: number) =>
    buildPdf([
      "<< /Type /Catalog /Pages 2 0 R >>",
      `<< /Type /Pages /Kids [${Array.from({ length: count }, (_, i) => `${String(i + 3)} 0 R`).join(" ")}] /Count ${String(count)} >>`,
      ...Array<string>(count).fill("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>"),
    ]);

  test("more pages than its limit, counted up to the first page past it", async () => {
    await finishPdf(flat(3), METADATA, { maxPages: 3 });
    await assert.rejects(
      finishPdf(flat(5), METADATA, { maxPages: 3 }),
      (error) => error instanceof ReportTooLargeError && error.counted === 4,
    );
  });

  test("a page tree that lists its nodes more than once", async () => {
    // 12 page tree nodes, each listing the next twice, and one page at the end
    const nodes = Array.from(
      { length: 12 },
      (_, i) => `<< /Type /Pages /Kids [${String(i + 3)} 0 R ${String(i + 3)} 0 R] /Count 1 >>`,
    );
    const pdf = buildPdf([
      "<< /Type /Catalog /Pages 2 0 R >>",
      ...nodes,
      "<< /Type /Page /Parent 13 0 R /MediaBox [0 0 200 200] >>",
    ]);
    await assert.rejects(finishPdf(pdf, METADATA, { maxPages: 10_000 }), failsWith("unreadable"));
  });

  test("a page tree that lists itself among its kids, stopped by the count of its nodes", async () => {
    const pdf = buildPdf([
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [2 0 R 3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>",
    ]);
    await assert.rejects(finishPdf(pdf, METADATA, { maxPages: 10 }), (error: unknown) => {
      assert.ok(failsWith("unreadable")(error), String(error));
      assert.match(String((error as Error).cause), /visits more nodes than objects/);
      return true;
    });
  });
});

suite("a PDF over the object limit", () => {
  test("is refused, also with its objects packed into an object stream", async () => {
    const objects = basics().concat(Array<string>(50).fill("null"));
    for (const many of [buildPdf(objects), buildPdf(objects, { packed: [4, 5, 6, 7, 8, 9] })]) {
      await assert.rejects(finishPdf(many, METADATA, { objectLimit: 52 }), failsWith("unreadable"));
    }
    await finishPdf(buildPdf(objects), METADATA, { objectLimit: 53 });
  });

  /** The three basic objects and `packed` null objects, all in one object stream. */
  const packedPdf = (packed: number) =>
    buildPdf(basics().concat(Array<string>(packed).fill("null")), {
      packed: Array.from({ length: packed }, (_, i) => i + 4),
    });

  test("stops the reading at the object after the limit, also with the last ones packed", async () => {
    // pdf-lib stores every object it reads through PDFContext.assign: its calls count what was read
    const assign = mock.method(PDFContext.prototype, "assign");
    const unpack = mock.method(PDFObjectStreamParser, "forStream");
    try {
      const unpacked = buildPdf(basics().concat(Array<string>(1_000).fill("null")));
      // 3 objects and a stream of 48, which the limit leaves room for with the stream itself: its
      // objects are read, and the cross-reference stream after it is the 53rd
      for (const [pdf, streams] of [
        [unpacked, 0],
        [packedPdf(48), 1],
      ] as const) {
        assign.mock.resetCalls();
        unpack.mock.resetCalls();
        await assert.rejects(
          finishPdf(pdf, METADATA, { objectLimit: 52 }),
          failsWith("unreadable"),
        );
        assert.ok(assign.mock.callCount() <= 52, `${String(assign.mock.callCount())} objects read`);
        assert.equal(unpack.mock.callCount(), streams);
      }
    } finally {
      assign.mock.restore();
      unpack.mock.restore();
    }
  });

  test("leaves an object stream that declares more objects than the limit has room for", async () => {
    const unpack = mock.method(PDFObjectStreamParser, "forStream");
    try {
      // after the 3 objects before it, a stream of 49 and the stream itself are one more than a
      // limit of 52 has room for
      await assert.rejects(
        finishPdf(packedPdf(49), METADATA, { objectLimit: 52 }),
        failsWith("unreadable"),
      );
      assert.equal(unpack.mock.callCount(), 0);
    } finally {
      unpack.mock.restore();
    }
  });
});
