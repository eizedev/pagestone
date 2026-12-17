// The check and the metadata of every finished PDF, on PDFs built for the test: each hostile one
// holds one thing a report never needs, and the check must refuse it wherever it stands, packed
// into an object stream, behind a reference or with an escaped name included.
import assert from "node:assert/strict";
import { mock, suite, test } from "node:test";
import {
  PDFContext,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFObjectStreamParser,
  PDFString,
} from "@cantoo/pdf-lib";
import { PdfEngineError, type PdfEngine } from "../../../src/engine/index.ts";
import { finishPdf } from "../../../src/engine/pdf/finish/finish.ts";
import { finished } from "../../../src/engine/pdf/finished-engine.ts";
import { allText, basics, buildPdf, utf16 } from "./fixtures.ts";
import { HOSTILE, linkWith } from "./hostile.ts";

const DATE = new Date(Date.UTC(2026, 0, 2, 3, 4, 5));
const METADATA = { title: "Quarterly report", producer: "Pagestone", date: DATE };

const failsWith = (code: string) => (error: unknown) =>
  error instanceof PdfEngineError && error.code === code;

suite("the check refuses", () => {
  for (const [name, objects] of Object.entries(HOSTILE)) {
    test(name, async () => {
      await assert.rejects(finishPdf(buildPdf(objects), METADATA), failsWith("refused"));
    });
  }

  test("JavaScript packed into an object stream, which the raw bytes do not show", async () => {
    const objects = basics("/Names 4 0 R").concat("<< /JavaScript 5 0 R >>", "<< /Names [] >>");
    const pdf = buildPdf(objects, { packed: [1, 4] });
    assert.ok(!Buffer.from(pdf).toString("latin1").includes("JavaScript"));
    await assert.rejects(finishPdf(pdf, METADATA), failsWith("refused"));
  });

  test("a second object of the same number in a later generation", async () => {
    const pdf = Buffer.concat([
      buildPdf(linkWith("/A 5 0 R").concat("<< /S /URI /URI (https://example.com/) >>")),
      Buffer.from("5 1 obj\n<< /S /Launch /F (calc.exe) >>\nendobj\n", "latin1"),
    ]);
    await assert.rejects(finishPdf(pdf, METADATA), failsWith("unreadable"));
  });

  test("references that name no object, which a viewer might follow elsewhere", async () => {
    const cases = [
      linkWith("/A << /S /GoTo /D [3 0 R /Fit] /Next 5 1 R >>").concat("<< /S /Launch /F (x) >>"),
      basics("", "/Annots 4 1 R").concat("[5 0 R]", "<< /Subtype /RichMedia /Rect [0 0 1 1] >>"),
      basics("", "/Annots 9 0 R"),
      linkWith("/A 5 1 R").concat("<< /S /Launch /F (x) >>"),
    ];
    for (const objects of cases) {
      await assert.rejects(finishPdf(buildPdf(objects), METADATA), failsWith("unreadable"));
    }
  });

  test("an older revision's object that a later one no longer uses", async () => {
    const pdf = Buffer.concat([
      buildPdf(basics()),
      Buffer.from("4 0 obj\n<< /S /JavaScript /JS (1) >>\nendobj\n", "latin1"),
    ]);
    await assert.rejects(finishPdf(pdf, METADATA), failsWith("refused"));
  });
});

suite("the check lets a report through", () => {
  test("links to https, mailto and places in the document", async () => {
    const objects = basics("/Dests 7 0 R", "/Annots [4 0 R 5 0 R 6 0 R 8 0 R]").concat(
      "<< /Type /Annot /Subtype /Link /Rect [0 0 1 1] /A << /Type /Action /S /URI /URI (https://example.com/a?b=c#d) >> >>",
      "<< /Type /Annot /Subtype /Link /Rect [0 0 1 1] /A << /S /URI /URI (MAILTO:someone@example.com?Subject=Hi&body=x&cc=b@example.com&bcc=c@example.com) >> >>",
      "<< /Type /Annot /Subtype /Link /Rect [0 0 1 1] /Dest /top >>",
      "<< /top [3 0 R /XYZ 0 200 0] >>",
      "<< /Subtype /Link /Rect [0 0 1 1] /A << /S /GoTo /D /top /Next << /S /URI /URI (https://example.com/) >> >> >>",
    );
    const pdf = await finishPdf(buildPdf(objects), METADATA);
    const document = await PDFDocument.load(pdf, { updateMetadata: false });
    assert.equal(document.getPage(0).node.Annots()?.size(), 4);
  });

  test("the attributes of structure elements in a tagged PDF, which are no actions", async () => {
    const objects = basics("/StructTreeRoot 4 0 R").concat(
      "<< /Type /StructTreeRoot /K [5 0 R 6 0 R] >>",
      "<< /Type /StructElem /S /TH /P 4 0 R /A << /O /Table /Scope /Column >> >>",
      "<< /S /L /P 4 0 R /A [<< /O /List /ListNumbering /Decimal >> 0 7 0 R] >>",
      "<< /O /Layout /Placement /Block >>",
    );
    await finishPdf(buildPdf(objects), METADATA);
  });

  test("an outline whose items follow each other, an escaped action type and a long array", async () => {
    const objects = basics("/Outlines 4 0 R", "/Annots [7 0 R]").concat(
      "<< /Type /Outlines /First 5 0 R /Last 6 0 R /Count 2 >>",
      "<< /Title (One) /Parent 4 0 R /Next 6 0 R /Dest [3 0 R /Fit] >>",
      "<< /Title (Two) /Parent 4 0 R /Prev 5 0 R /Dest [3 0 R /Fit] >>",
      "<< /Subtype /Link /Rect [0 0 1 1] /A << /S /#55RI /URI (https://example.com/) >> >>",
      `[${"0 ".repeat(600_000)}]`,
    );
    await finishPdf(buildPdf(objects), METADATA);
  });

  test("objects from an object stream, written out unpacked", async () => {
    const objects = basics("/Dests 4 0 R").concat("<< /top [3 0 R /Fit] >>");
    const pdf = await finishPdf(buildPdf(objects, { packed: [2, 3, 4] }), METADATA);
    const text = Buffer.from(pdf).toString("latin1");
    assert.ok(!/\/ObjStm|\/XRef/.test(text));
    assert.match(text, /\/top \[\s*3 0 R \/Fit\s*\]/);
  });
});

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

/** The information dictionary of a PDF, as text. */
async function info(pdf: Uint8Array): Promise<Record<string, string>> {
  const document = await PDFDocument.load(pdf, { updateMetadata: false });
  const dict = document.context.lookup(document.context.trailerInfo.Info);
  assert.ok(dict && "entries" in dict);
  return Object.fromEntries(
    (dict as unknown as { entries(): [PDFName, unknown][] })
      .entries()
      .map(([key, value]) => [
        key.decodeText(),
        value instanceof PDFString || value instanceof PDFHexString ? value.decodeText() : "",
      ]),
  );
}

suite("the metadata", () => {
  const MARKER = "marker-user-on-marker-host";
  const xmp = `<x:xmpmeta><rdf:Description pdf:Producer="${MARKER}"/></x:xmpmeta>`;
  const xmpStream = `<< /Type /Metadata /Subtype /XML /Length ${String(xmp.length)} >>\nstream\n${xmp}\nendstream`;

  test("holds the title, the producer and the job's date, and nothing Chromium wrote", async () => {
    const objects = basics("/Metadata 5 0 R", "/Metadata 6 0 R").concat(
      `<< /Title (Old) /Creator (${MARKER}) /Producer (Skia/PDF) /Author (${MARKER}) /CreationDate (D:20200101000000+05'00') >>`,
      xmpStream,
      xmpStream,
    );
    const trailer = "/Info 4 0 R /ID [<0123> <0123>]";
    const pdf = await finishPdf(buildPdf(objects, { trailer }), METADATA);
    assert.deepEqual(await info(pdf), {
      Title: "Quarterly report",
      Producer: "Pagestone",
      CreationDate: "D:20260102030405Z",
      ModDate: "D:20260102030405Z",
    });
    const text = await allText(pdf);
    for (const gone of [MARKER, utf16(MARKER), "Skia", "/Metadata", "xmpmeta", "Old", "/ID"]) {
      assert.ok(!text.includes(gone), gone);
    }
  });

  test("removes metadata that came packed in an object stream", async () => {
    const objects = basics("/Metadata 5 0 R").concat(`<< /Creator (${MARKER}) >>`, xmpStream);
    const pdf = buildPdf(objects, { packed: [1, 4], trailer: "/Info 4 0 R" });
    const text = await allText(await finishPdf(pdf, METADATA));
    assert.ok(!text.includes(MARKER));
  });

  test("keeps the document's own title when the job names none", async () => {
    const objects = basics().concat(
      `<< /Title <${Buffer.from("﻿Ä report", "utf16le").swap16().toString("hex")}> >>`,
    );
    const pdf = buildPdf(objects, { trailer: "/Info 4 0 R" });
    const metadata = { title: undefined, producer: "Acme Reports", date: DATE };
    const { Title, Producer } = await info(await finishPdf(pdf, metadata));
    assert.deepEqual({ Title, Producer }, { Title: "Ä report", Producer: "Acme Reports" });
  });

  test("has no title when neither the job nor the document names one", async () => {
    const pdf = await finishPdf(buildPdf(basics()), { ...METADATA, title: undefined });
    assert.equal((await info(pdf)).Title, undefined);
  });
});

suite("every engine's PDF passes the check", () => {
  /** An engine that returns the same PDF for every document, and counts its calls. */
  function fakeEngine(pdf: Uint8Array) {
    const calls: string[] = [];
    const engine: PdfEngine = {
      start: () => Promise.resolve(void calls.push("start")),
      print: () => Promise.resolve(pdf),
      close: () => Promise.resolve(void calls.push("close")),
    };
    return { engine, calls };
  }

  test("a hostile PDF from the engine fails the job", async () => {
    const { engine } = fakeEngine(buildPdf(HOSTILE["a form"] ?? []));
    await assert.rejects(finished(engine).print("<p>Report"), failsWith("refused"));
  });

  test("a harmless one gets its metadata, with the producer of the job", async () => {
    const { engine, calls } = fakeEngine(buildPdf(basics()));
    const wrapped = finished(engine);
    await wrapped.start();
    const job = { title: "Report", date: DATE, producer: "Acme Reports" };
    const pdf = await wrapped.print("<p>Report", job);
    await wrapped.close();
    assert.deepEqual(calls, ["start", "close"]);
    const { Title, Producer, CreationDate } = await info(pdf);
    assert.deepEqual(
      { Title, Producer, CreationDate },
      {
        Title: "Report",
        Producer: "Acme Reports",
        CreationDate: "D:20260102030405Z",
      },
    );
    assert.equal((await info(await finished(engine).print(""))).Producer, "Pagestone");
  });

  test("an empty producer and an invalid date are errors of the caller", async () => {
    const { engine } = fakeEngine(buildPdf(basics()));
    await assert.rejects(finished(engine).print("", { producer: " " }), RangeError);
    await assert.rejects(finished(engine).print("", { date: new Date(Number.NaN) }), RangeError);
  });
});
